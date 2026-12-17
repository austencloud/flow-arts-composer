// Draws the opening menu (layout A, Austen's pick 12-15): a quiet column over the live camp, then
// Look around with a strip of place pictures, time of day, on foot or fly, and Go there.
// What each choice does lives in FlowFestMenu.cpp.
#include "FlowFestHUD.h"
#include "FlowFestCharacter.h"
#include "CanvasItem.h"
#include "Components/InputComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Font.h"
#include "Engine/Texture2D.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "HAL/PlatformMisc.h"
#include "ImageUtils.h"
#include "InputCoreTypes.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Rendering/SlateRenderer.h"

namespace
{
const FLinearColor MenuInk(.95f, .94f, .90f, 1.f);
const FLinearColor MenuSoft(.91f, .89f, .85f, 1.f);
const FLinearColor MenuMuted(.73f, .76f, .75f, 1.f);
const FLinearColor MenuAccent(.94f, .70f, .37f, 1.f);
const FLinearColor MenuNight(.024f, .047f, .063f, 1.f);
struct FMenuOption { const TCHAR* Label; const TCHAR* Key; };
}

void AFlowFestHUD::BeginPlay()
{
    Super::BeginPlay();
    // With the opening menu, the HUD owns Esc so the game never quits from it by accident.
    if (PlayerOwner && FParse::Param(FCommandLine::Get(), TEXT("FlowFestMenu")))
    {
        EnableInput(PlayerOwner);
        if (InputComponent) InputComponent->BindKey(EKeys::Escape, IE_Pressed, this, &AFlowFestHUD::OnEscape);
        FString Script;
        if (FParse::Value(FCommandLine::Get(), TEXT("FlowFestMenuDo="), Script)) Script.ParseIntoArray(MenuScript, TEXT("+"));
    }
}

void AFlowFestHUD::RunMenuScript(AFlowFestCharacter* Traveler)
{
    if (MenuScript.IsEmpty() || !GetWorld() || GetWorld()->GetTimeSeconds() < NextMenuStep) return;
    NextMenuStep = GetWorld()->GetTimeSeconds() + 2.5f;
    const FString Step = MenuScript[0];
    MenuScript.RemoveAt(0);
    UE_LOG(LogTemp, Display, TEXT("FlowFestMenu step %s (menu %s, page %d, place %s)"), *Step,
        Traveler->IsMenuOpen() ? TEXT("open") : TEXT("closed"), Traveler->GetMenuPage(), *Traveler->GetMenuPlace());
    if (Step == TEXT("esc")) OnEscape();
    else HandleMenuClick(Traveler, Step);
}

void AFlowFestHUD::OnEscape()
{
    AFlowFestCharacter* Traveler = PlayerOwner ? Cast<AFlowFestCharacter>(PlayerOwner->GetPawn()) : nullptr;
    if (!Traveler) return;
    if (Traveler->IsMenuEnabled()) Traveler->MenuBack();
    else if (Traveler->IsWardrobeOpen()) Traveler->ToggleWardrobe();
    else FPlatformMisc::RequestExit(false);
}

void AFlowFestHUD::MenuText(const FString& Text, FLinearColor Color, float X, float Y, float Px, FName Face, bool bShadow)
{
    if (!RuntimeFont) { DrawText(Text, Color, X, Y, nullptr, Px / 14.f); return; }
    const FSlateFontInfo Info(RuntimeFont, FMath::Max(6, FMath::RoundToInt(Px * .75f)), Face.IsNone() ? FName(TEXT("Regular")) : Face);
    FCanvasTextItem Item(FVector2D(X, Y), FText::FromString(Text), Info, Color);
    if (bShadow) Item.EnableShadow(FLinearColor(0.f, 0.f, 0.f, .85f), FVector2D(1.f, 1.f));
    Canvas->DrawItem(Item);
}

FVector2D AFlowFestHUD::MenuMeasure(const FString& Text, float Px, FName Face) const
{
    if (RuntimeFont && FSlateApplication::IsInitialized() && FSlateApplication::Get().GetRenderer())
    {
        const FSlateFontInfo Info(RuntimeFont, FMath::Max(6, FMath::RoundToInt(Px * .75f)), Face.IsNone() ? FName(TEXT("Regular")) : Face);
        return FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(Text, Info);
    }
    return FVector2D(Text.Len() * Px * .52f, Px * 1.2f);
}

void AFlowFestHUD::MenuShade(float X, float Y, float W, float H, float AlphaStart, float AlphaEnd, bool bAcross)
{
    // A soft gradient from strips that meet on whole pixels, so no seam darkens or shows through.
    const int32 From = FMath::RoundToInt(bAcross ? X : Y);
    const int32 To = FMath::RoundToInt(bAcross ? X + W : Y + H);
    const int32 Length = FMath::Max(1, To - From);
    const int32 Steps = FMath::Min(Length, 96);
    for (int32 I = 0; I < Steps; ++I)
    {
        const int32 A = From + Length * I / Steps, B = From + Length * (I + 1) / Steps;
        if (B <= A) continue;
        const float T = (I + .5f) / Steps;
        const FLinearColor C(MenuNight.R, MenuNight.G, MenuNight.B, FMath::Lerp(AlphaStart, AlphaEnd, T));
        if (bAcross) DrawRect(C, A, FMath::RoundToFloat(Y), B - A, FMath::RoundToFloat(H));
        else DrawRect(C, FMath::RoundToFloat(X), A, FMath::RoundToFloat(W), B - A);
    }
}

void AFlowFestHUD::MenuPill(float X, float Y, float W, float H, FLinearColor Color)
{
    // Rounded ends, one whole pixel row at a time.
    const float X0 = FMath::RoundToFloat(X), Y0 = FMath::RoundToFloat(Y), W0 = FMath::RoundToFloat(W);
    const int32 Rows = FMath::Max(1, FMath::RoundToInt(H));
    const float R = Rows * .5f;
    for (int32 Row = 0; Row < Rows; ++Row)
    {
        const float Dy = Row + .5f - R;
        const float Inset = FMath::RoundToFloat(R - FMath::Sqrt(FMath::Max(0.f, R * R - Dy * Dy)));
        DrawRect(Color, X0 + Inset, Y0 + Row, FMath::Max(0.f, W0 - 2.f * Inset), 1.f);
    }
}

void AFlowFestHUD::MenuOutline(float X, float Y, float W, float H, float T, FLinearColor Color)
{
    DrawRect(Color, X, Y, W, T);
    DrawRect(Color, X, Y + H - T, W, T);
    DrawRect(Color, X, Y + T, T, H - 2.f * T);
    DrawRect(Color, X + W - T, Y + T, T, H - 2.f * T);
}

UTexture2D* AFlowFestHUD::MenuCard(const FString& Place)
{
    // The build takes a picture of each place after its smoke test and leaves it in MenuCards/.
    if (const TObjectPtr<UTexture2D>* Found = MenuCards.Find(Place)) return Found->Get();
    if (MenuCardsTried.Contains(Place)) return nullptr;
    MenuCardsTried.Add(Place);
    const FString Path = FPaths::Combine(FPaths::ProjectDir(), TEXT("MenuCards"), Place + TEXT(".png"));
    if (!FPaths::FileExists(Path)) return nullptr;
    UTexture2D* Texture = FImageUtils::ImportFileAsTexture2D(Path);
    if (Texture) MenuCards.Add(Place, Texture);
    return Texture;
}

void AFlowFestHUD::DrawMenu(AFlowFestCharacter* Traveler)
{
    const float S = FMath::Min(Canvas->SizeX / 1920.f, Canvas->SizeY / 1080.f);
    if (Traveler->GetMenuPage() == 1) DrawMenuLook(Traveler, S);
    else DrawMenuFront(Traveler, S);
}

void AFlowFestHUD::DrawMenuFront(AFlowFestCharacter* Traveler, float S)
{
    const float W = Canvas->SizeX, H = Canvas->SizeY;
    MenuShade(0.f, 0.f, W * .34f, H, .86f, .5f, true);
    MenuShade(W * .34f, 0.f, W * .26f, H, .5f, 0.f, true);

    const float X = 150.f * S;
    float Y = 300.f * S;
    MenuText(Traveler->GetContinueLine().StartsWith(TEXT("Friday")) ? TEXT("F R I D A Y   ·   M O R N I N G") : TEXT("T H U R S D A Y   ·   A R R I V A L"),
        MenuAccent, X, Y, 15.f * S, TEXT("Bold"));
    Y += 30.f * S;
    MenuText(TEXT("Flow Fest"), MenuInk, X - 4.f * S, Y, 92.f * S, TEXT("Light"));
    Y += 170.f * S;

    struct FItem { FName Key; FString Label; FString Sub; float Px; };
    TArray<FItem> Items;
    if (Traveler->CanContinue()) Items.Add({ TEXT("continue"), TEXT("Continue"), Traveler->GetContinueLine(), 44.f });
    Items.Add({ TEXT("new"), TEXT("New arrival"), Traveler->CanContinue() ? FString() : FString(TEXT("Start Thursday at the gate")), 44.f });
    Items.Add({ TEXT("look"), TEXT("Look around"), FString(), 44.f });
    Items.Add({ TEXT("quit"), TEXT("Quit"), FString(), 28.f });

    bool bAnyHover = false;
    for (const FItem& Item : Items) bAnyHover |= Hovered == Item.Key;
    for (int32 I = 0; I < Items.Num(); ++I)
    {
        const FItem& Item = Items[I];
        if (Item.Key == TEXT("quit")) Y += 26.f * S;
        const bool bOn = bAnyHover ? Hovered == Item.Key : I == 0;
        const float LabelH = Item.Px * 1.22f * S;
        const float SubH = Item.Sub.IsEmpty() ? 0.f : 32.f * S;
        const float ItemH = 18.f * S + LabelH + SubH + 18.f * S;
        if (bOn) DrawRect(MenuAccent, X, Y, 3.f * S, ItemH);
        MenuText(Item.Label, bOn ? FLinearColor::White : Item.Key == TEXT("quit") ? MenuMuted : MenuSoft, X + 30.f * S, Y + 18.f * S, Item.Px * S, TEXT("Light"));
        if (!Item.Sub.IsEmpty()) MenuText(Item.Sub, MenuMuted, X + 30.f * S, Y + 18.f * S + LabelH + 4.f * S, 20.f * S);
        AddHitBox(FVector2D(X, Y), FVector2D(600.f * S, ItemH), Item.Key, true);
        Y += ItemH;
    }
    if (!GetBuildLine().IsEmpty())
        MenuText(GetBuildLine(), FLinearColor(MenuMuted.R, MenuMuted.G, MenuMuted.B, .6f), X, H - 84.f * S, 16.f * S);
}

void AFlowFestHUD::DrawMenuLook(AFlowFestCharacter* Traveler, float S)
{
    const float W = Canvas->SizeX, H = Canvas->SizeY;
    MenuShade(0.f, 0.f, W, H * .18f, .55f, 0.f, false);
    MenuShade(0.f, H * .44f, W, H * .24f, 0.f, .6f, false);
    MenuShade(0.f, H * .68f, W, H * .32f, .6f, .92f, false);

    const float Left = 90.f * S, Right = W - 90.f * S;
    const FString Label = TEXT("L O O K   A R O U N D");
    MenuText(Label, MenuAccent, Left, 84.f * S, 15.f * S, TEXT("Bold"));
    MenuText(AFlowFestCharacter::MenuPlaceName(Traveler->GetMenuPlace()), MenuInk,
        Left + MenuMeasure(Label, 15.f * S, TEXT("Bold")).X + 30.f * S, 50.f * S, 56.f * S, TEXT("Light"));

    // Esc, top right.
    const FString Back = TEXT("back to the menu");
    const FVector2D BackSize = MenuMeasure(Back, 18.f * S);
    const float BackX = Right - BackSize.X;
    MenuText(Back, MenuSoft, BackX, 72.f * S, 18.f * S);
    const FVector2D KeySize = MenuMeasure(TEXT("Esc"), 17.f * S, TEXT("Bold"));
    const float KeyW = KeySize.X + 18.f * S, KeyX = BackX - KeyW - 10.f * S;
    MenuOutline(KeyX, 68.f * S, KeyW, 30.f * S, 1.f, FLinearColor(MenuInk.R, MenuInk.G, MenuInk.B, .45f));
    MenuText(TEXT("Esc"), MenuSoft, KeyX + 9.f * S, 72.f * S, 17.f * S, TEXT("Bold"));
    AddHitBox(FVector2D(KeyX, 64.f * S), FVector2D(Right - KeyX, 40.f * S), TEXT("back"), true);

    // The strip of places.
    const TArray<FString>& Places = AFlowFestCharacter::MenuPlaces();
    const float Gap = 18.f * S, CardH = 160.f * S;
    const float CardW = (Right - Left - Gap * (Places.Num() - 1)) / Places.Num();
    const float CardY = H - 150.f * S - CardH;
    for (int32 I = 0; I < Places.Num(); ++I)
    {
        const FString& Place = Places[I];
        const FName Key(*(TEXT("place:") + Place));
        const float CX = Left + I * (CardW + Gap);
        const bool bOn = Place == Traveler->GetMenuPlace();
        const bool bOver = Hovered == Key;
        if (bOn) MenuOutline(CX - 7.f * S, CardY - 7.f * S, CardW + 14.f * S, CardH + 14.f * S, 3.f * S, MenuAccent);
        if (UTexture2D* Picture = MenuCard(Place))
        {
            // Cover the card: crop the picture's sides to the card's shape.
            const float PictureAspect = Picture->GetSizeY() > 0 ? float(Picture->GetSizeX()) / Picture->GetSizeY() : 16.f / 9.f;
            const float CardAspect = CardW / CardH;
            float U = 0.f, V = 0.f, UL = 1.f, VL = 1.f;
            if (CardAspect < PictureAspect) { UL = CardAspect / PictureAspect; U = (1.f - UL) * .5f; }
            else { VL = PictureAspect / CardAspect; V = (1.f - VL) * .5f; }
            const float Light = bOn ? 1.f : bOver ? .9f : .66f;
            DrawTexture(Picture, CX, CardY, CardW, CardH, U, V, UL, VL, FLinearColor(Light, Light, Light, 1.f), BLEND_Opaque);
        }
        else DrawRect(bOver || bOn ? FLinearColor(.12f, .17f, .18f, 1.f) : FLinearColor(.07f, .10f, .11f, 1.f), CX, CardY, CardW, CardH);
        MenuShade(CX, CardY + CardH * .55f, CardW, CardH * .45f, 0.f, .55f, false);
        MenuText(AFlowFestCharacter::MenuPlaceName(Place), bOn || bOver ? FLinearColor::White : MenuSoft, CX + 14.f * S, CardY + CardH - 34.f * S, 19.f * S, TEXT("Bold"), true);
        AddHitBox(FVector2D(CX, CardY), FVector2D(CardW, CardH), Key, true);
    }

    // Time of day, on foot or fly, the two side rooms, and Go there.
    const float BarH = 56.f * S, BarY = H - 60.f * S - BarH;
    const FLinearColor Track(1.f, 1.f, 1.f, .09f);
    float BX = Left;
    auto Segments = [&](const TArray<FMenuOption>& Options, int32 Selected)
    {
        const float Pad = 24.f * S, Inner = 6.f * S, OptionH = BarH - 2.f * Inner;
        TArray<float> Widths;
        float Total = Inner;
        for (const FMenuOption& Option : Options) { Widths.Add(MenuMeasure(Option.Label, 19.f * S).X + 2.f * Pad); Total += Widths.Last() + Inner; }
        MenuPill(BX, BarY, Total, BarH, Track);
        float OX = BX + Inner;
        for (int32 I = 0; I < Options.Num(); ++I)
        {
            const FName Key(Options[I].Key);
            const bool bOn = I == Selected, bOver = Hovered == Key;
            if (bOn) MenuPill(OX, BarY + Inner, Widths[I], OptionH, MenuInk);
            else if (bOver) MenuPill(OX, BarY + Inner, Widths[I], OptionH, FLinearColor(1.f, 1.f, 1.f, .12f));
            const float TextY = BarY + Inner + (OptionH - MenuMeasure(Options[I].Label, 19.f * S).Y) * .5f;
            MenuText(Options[I].Label, bOn ? FLinearColor(.075f, .1f, .11f, 1.f) : MenuSoft, OX + Pad, TextY, 19.f * S, bOn ? FName(TEXT("Bold")) : NAME_None);
            AddHitBox(FVector2D(OX, BarY + Inner), FVector2D(Widths[I], OptionH), Key, true);
            OX += Widths[I] + Inner;
        }
        BX += Total + 24.f * S;
    };
    const float Hour = Traveler->GetMenuHour();
    Segments({ { TEXT("Morning"), TEXT("hour:9") }, { TEXT("Afternoon"), TEXT("hour:15") }, { TEXT("Dusk"), TEXT("hour:17.5") }, { TEXT("Night"), TEXT("hour:22.5") } },
        Hour < 12.f ? 0 : Hour < 16.5f ? 1 : Hour < 19.f ? 2 : 3);
    Segments({ { TEXT("On foot"), TEXT("fly:0") }, { TEXT("Fly"), TEXT("fly:1") } }, Traveler->IsMenuFly() ? 1 : 0);
    const FMenuOption Links[] = { { TEXT("Characters & props"), TEXT("wardrobe") }, { TEXT("Performance library"), TEXT("library") } };
    for (const FMenuOption& Link : Links)
    {
        const FName Key(Link.Key);
        const FVector2D Size = MenuMeasure(Link.Label, 19.f * S);
        MenuText(Link.Label, Hovered == Key ? FLinearColor::White : MenuSoft, BX + 6.f * S, BarY + (BarH - Size.Y) * .5f, 19.f * S);
        if (Hovered == Key) DrawRect(MenuAccent, BX + 6.f * S, BarY + (BarH + Size.Y) * .5f + 2.f * S, Size.X, 2.f * S);
        AddHitBox(FVector2D(BX, BarY), FVector2D(Size.X + 12.f * S, BarH), Key, true);
        BX += Size.X + 30.f * S;
    }
    const FString Go = TEXT("Go there");
    const FVector2D GoSize = MenuMeasure(Go, 22.f * S, TEXT("Bold"));
    const float GoW = GoSize.X + 80.f * S, GoX = Right - GoW;
    MenuPill(GoX, BarY, GoW, BarH, Hovered == TEXT("go") ? FLinearColor(.98f, .77f, .46f, 1.f) : MenuAccent);
    MenuText(Go, FLinearColor(.10f, .07f, .03f, 1.f), GoX + 40.f * S, BarY + (BarH - GoSize.Y) * .5f, 22.f * S, TEXT("Bold"));
    AddHitBox(FVector2D(GoX, BarY), FVector2D(GoW, BarH), TEXT("go"), true);
}

void AFlowFestHUD::HandleMenuClick(AFlowFestCharacter* Traveler, const FString& Key)
{
    Hovered = NAME_None;
    if (Key == TEXT("continue")) Traveler->MenuContinue();
    else if (Key == TEXT("new")) Traveler->MenuNewArrival();
    else if (Key == TEXT("look")) Traveler->MenuShowLookAround();
    else if (Key == TEXT("quit")) Traveler->MenuQuit();
    else if (Key == TEXT("back")) Traveler->MenuBack();
    else if (Key.StartsWith(TEXT("place:"))) Traveler->MenuPreviewPlace(Key.Mid(6));
    else if (Key.StartsWith(TEXT("hour:"))) Traveler->MenuSetHour(FCString::Atof(*Key.Mid(5)));
    else if (Key == TEXT("fly:0")) Traveler->MenuSetFly(false);
    else if (Key == TEXT("fly:1")) Traveler->MenuSetFly(true);
    else if (Key == TEXT("wardrobe")) Traveler->MenuOpenWardrobe();
    else if (Key == TEXT("library")) Traveler->MenuOpenLibrary();
    else if (Key == TEXT("go")) Traveler->MenuGoThere();
}
