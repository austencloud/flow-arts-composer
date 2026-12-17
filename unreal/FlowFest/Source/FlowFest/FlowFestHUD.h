#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "FlowFestHUD.generated.h"

class UTexture2D;

UCLASS()
class FLOWFEST_API AFlowFestHUD : public AHUD
{
    GENERATED_BODY()
public:
    AFlowFestHUD();
    virtual void DrawHUD() override;
    virtual void NotifyHitBoxClick(FName BoxName) override;
    virtual void NotifyHitBoxBeginCursorOver(FName BoxName) override { Hovered = BoxName; }
    virtual void NotifyHitBoxEndCursorOver(FName BoxName) override { if (Hovered == BoxName) Hovered = NAME_None; }
private:
    UPROPERTY() TObjectPtr<UFont> RuntimeFont;
    void DrawLabel(const FString& Text, FLinearColor Color, float X, float Y, UFont* Font, float Scale);
    void DrawWardrobe(class AFlowFestCharacter* Traveler);
    FName Hovered;
    // Installed copy: the date of the build the Start menu opens, read once from BuildInfo.txt beside the game.
    FString BuildLine;
    bool bBuildLineRead = false;
    const FString& GetBuildLine();
    int32 PropPage = 0;

    // Opening menu (FlowFestHUDMenu.cpp).
    virtual void BeginPlay() override;
    void OnEscape();
    void DrawMenu(class AFlowFestCharacter* Traveler);
    void DrawMenuFront(class AFlowFestCharacter* Traveler, float S);
    void DrawMenuLook(class AFlowFestCharacter* Traveler, float S);
    void HandleMenuClick(class AFlowFestCharacter* Traveler, const FString& Key);
    void MenuText(const FString& Text, FLinearColor Color, float X, float Y, float Px, FName Face = NAME_None, bool bShadow = false);
    FVector2D MenuMeasure(const FString& Text, float Px, FName Face = NAME_None) const;
    void MenuShade(float X, float Y, float W, float H, float AlphaStart, float AlphaEnd, bool bAcross);
    void MenuPill(float X, float Y, float W, float H, FLinearColor Color);
    void MenuOutline(float X, float Y, float W, float H, float T, FLinearColor Color);
    UTexture2D* MenuCard(const FString& Place);
    UPROPERTY() TMap<FString, TObjectPtr<UTexture2D>> MenuCards;
    TSet<FString> MenuCardsTried;
    // -FlowFestMenuDo=look+place:fire+go+esc clicks through the menu off screen, one step every 2.5 s from 8 s.
    TArray<FString> MenuScript;
    float NextMenuStep = 8.f;
    void RunMenuScript(class AFlowFestCharacter* Traveler);
};
