// The opening menu of the installed game (-FlowFestMenu): Continue, New arrival, Look around, Quit.
// Look around moves the live camera to each built place, lets the player pick the time of day and
// go there on foot or flying. The HUD draws it (FlowFestHUDMenu.cpp); this file holds what it does.
#include "FlowFestCharacter.h"
#include "FlowFestAvatarComponent.h"
#include "FlowFestWorld.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "HAL/PlatformMisc.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

const TArray<FString>& AFlowFestCharacter::MenuPlaces()
{
    // Only places whose pictures hold up. Left out on 12-15: the jam club at 10 PM (nearly black)
    // and the jam seen from outside (dark, repeats the stage).
    static const TArray<FString> Places = {
        TEXT("gate"), TEXT("camp"), TEXT("upper"), TEXT("woods"), TEXT("fire"), TEXT("jam-entrance"), TEXT("jam-stage"), TEXT("overview") };
    return Places;
}

FString AFlowFestCharacter::MenuPlaceName(const FString& Place)
{
    if (Place == TEXT("gate")) return TEXT("Gate");
    if (Place == TEXT("camp")) return TEXT("Camp");
    if (Place == TEXT("upper")) return TEXT("Upper camp");
    if (Place == TEXT("woods")) return TEXT("Woods");
    if (Place == TEXT("fire")) return TEXT("Fire circle");
    if (Place == TEXT("jam-entrance")) return TEXT("Jam entrance");
    if (Place == TEXT("jam-stage")) return TEXT("Jam stage");
    if (Place == TEXT("overview")) return TEXT("From above");
    return Place;
}

float AFlowFestCharacter::MenuPlaceHour(const FString& Place)
{
    // Each place opens at the hour its menu picture was taken.
    if (Place == TEXT("gate")) return 16.f;
    if (Place == TEXT("upper")) return 17.f;
    if (Place == TEXT("woods") || Place == TEXT("overview")) return 15.f;
    if (Place == TEXT("fire")) return 23.f;
    if (Place == TEXT("jam-entrance")) return 20.f;
    if (Place == TEXT("jam-stage")) return 21.f;
    return 17.5f;
}

void AFlowFestCharacter::ReadSavedJourney()
{
    const UFlowFestSaveGame* Save = Cast<UFlowFestSaveGame>(UGameplayStatics::LoadGameFromSlot(SaveSlot(), 0));
    bSavedJourney = ValidateSave(Save);
    ContinueLine.Empty();
    if (bJourneyActive) { ContinueLine = TEXT("Back where you were"); return; }
    if (!bSavedJourney) return;
    const int32 HH = FMath::FloorToInt(Save->Hour);
    const int32 MM = FMath::FloorToInt((Save->Hour - HH) * 60.f);
    ContinueLine = FString::Printf(TEXT("%s  \u00B7  %d:%02d %s  \u00B7  your last save"),
        Save->Phase == EFlowFestPhase::Morning ? TEXT("Friday") : TEXT("Thursday"),
        HH % 12 == 0 ? 12 : HH % 12, MM, HH < 12 ? TEXT("AM") : TEXT("PM"));
}

void AFlowFestCharacter::SetMenuInput(bool bOpen)
{
    APlayerController* PC = Cast<APlayerController>(GetController());
    if (!PC) return;
    bForward = bBack = bLeft = bRight = bSprint = bRise = bDescend = false;
    GetCharacterMovement()->StopMovementImmediately();
    PC->bShowMouseCursor = bOpen;
    PC->bEnableClickEvents = bOpen;
    PC->bEnableMouseOverEvents = bOpen;
    if (bOpen)
    {
        // The pawn's keys stay off while the menu is up; the HUD keeps Esc.
        DisableInput(PC);
        FInputModeGameAndUI Mode;
        Mode.SetHideCursorDuringCapture(false);
        PC->SetInputMode(Mode);
    }
    else
    {
        EnableInput(PC);
        PC->SetInputMode(FInputModeGameOnly());
    }
}

void AFlowFestCharacter::StartMenu()
{
    FString Page, Place;
    FParse::Value(FCommandLine::Get(), TEXT("FlowFestMenuPlace="), Place);
    if (MenuPlaces().Contains(Place.ToLower())) MenuPlace = Place.ToLower();
    MenuPreviewPlace(MenuPlace);
    float Hour = -1.f;
    if (FParse::Value(FCommandLine::Get(), TEXT("FlowFestHour="), Hour) && FMath::IsFinite(Hour) && Hour >= 0.f && Hour < 24.f) MenuSetHour(Hour);
    OpenMenu();
    if (FParse::Value(FCommandLine::Get(), TEXT("FlowFestMenuPage="), Page) && Page == TEXT("look")) MenuPage = 1;
}

void AFlowFestCharacter::OpenMenu()
{
    if (bWardrobeOpen) ToggleWardrobe();
    if (bJourneyActive) SaveProgress();
    ReadSavedJourney();
    bMenuOpen = true;
    MenuPage = 0;
    SetMenuInput(true);
}

void AFlowFestCharacter::CloseMenu()
{
    bMenuOpen = false;
    SetMenuInput(false);
}

void AFlowFestCharacter::MenuBack()
{
    if (bMenuOpen)
    {
        if (MenuPage == 1) { MenuPage = 0; return; }
        if (bJourneyActive || bLookVisit) CloseMenu();
        return;
    }
    if (bWardrobeOpen) { ToggleWardrobe(); return; }
    OpenMenu();
}

void AFlowFestCharacter::MenuContinue()
{
    if (bJourneyActive) { CloseMenu(); return; }
    if (!bSavedJourney) { MenuNewArrival(); return; }
    CloseMenu();
    LoadProgress();
}

void AFlowFestCharacter::MenuNewArrival()
{
    CloseMenu();
    Restart();
}

void AFlowFestCharacter::MenuShowLookAround()
{
    // Looking around ends the journey for now; it is saved first, and Continue brings it back.
    if (bJourneyActive) { SaveProgress(); bJourneyActive = false; bSavedJourney = true; ReadSavedJourney(); }
    MenuPage = 1;
    MenuPreviewPlace(MenuPlace);
}

void AFlowFestCharacter::MenuPreviewPlace(const FString& Place)
{
    if (!FestivalWorld || !MenuPlaces().Contains(Place)) return;
    StopFlow();
    if (VisitorAction != EFlowFestVisitorAction::None) EndVisitorActivity();
    VisitorStandRemaining = 0.f;
    bInVehicle = false;
    bOnEUC = false;
    MenuPlace = Place;
    ReviewSite = Place;
    PlaceReviewCamera();
    if (!bMenuHourPicked) MenuHour = MenuPlaceHour(Place);
    FestivalWorld->SetTimeOfDay(MenuHour);
}

void AFlowFestCharacter::MenuSetHour(float Hour)
{
    bMenuHourPicked = true;
    MenuHour = FMath::Clamp(Hour, 0.f, 23.99f);
    if (FestivalWorld) FestivalWorld->SetTimeOfDay(MenuHour);
}

void AFlowFestCharacter::MenuGoThere()
{
    if (!FestivalWorld) return;
    CloseMenu();
    bLookVisit = true;
    bReviewMode = true;
    if (!bMenuFly)
    {
        // The same step down to the ground as -FlowFestExplore.
        FVector Position = GetActorLocation();
        Position.Z = FestivalWorld->SampleGround(Position.X * .01f, Position.Y * .01f) + 110.f;
        SetActorLocation(Position, false);
        bPhotoFly = false;
        bFirstPerson = false;
        GetCharacterMovement()->SetMovementMode(MOVE_Walking);
        if (AController* C = GetController()) C->SetControlRotation(FRotator(-8.f, C->GetControlRotation().Yaw, 0.f));
    }
    SyncModeVisuals();
    Notify(TEXT("Looking around. Esc opens the menu."));
}

void AFlowFestCharacter::MenuOpenWardrobe()
{
    bMenuFly = false;
    MenuGoThere();
    ToggleWardrobe();
}

void AFlowFestCharacter::MenuOpenLibrary()
{
    bMenuFly = false;
    MenuGoThere();
    OpenPerformanceLibrary();
}

void AFlowFestCharacter::MenuQuit()
{
    if (bJourneyActive) SaveProgress();
    ReportFrameTiming();
    FPlatformMisc::RequestExit(false);
}
