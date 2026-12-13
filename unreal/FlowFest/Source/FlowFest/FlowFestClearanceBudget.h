#pragma once

#include "CoreMinimal.h"
#include "UObject/WeakObjectPtrTemplates.h"

class AActor;
class USkeletalMeshComponent;

/**
 * Which crowd bodies solve arm clearance exactly, against their estimated capsules, or not at all.
 * The exact solve costs milliseconds a body, so a frame affords only a handful. Shared by the jam
 * slice and the festival's own crowd (the camp measured 10 fps with every visible body exact,
 * 80 fps with none, 2026-12-06).
 */
struct FFlowFestClearanceBudget
{
    /** Spinners nearest the camera kept on the exact solve, besides the partner. */
    int32 ExactLimit = 1;
    int32 ExactBodies = 0, SkippedBodies = 0, ExactSwitches = 0;

    /**
     * Empty-handed bodies skip the solve. The partner and the ExactLimit spinners nearest the eye,
     * within 9 m, keep the exact solve; every other spinner solves against the capsules. A body
     * newly made exact pays for a few cold solves and its prepared motion for several seconds, so
     * the choice changes rarely: an exact body stays exact for at least 6 s, counts as 40% nearer
     * than it is, and lets go only past 12 m. Drops bodies that no longer exist from the list.
     */
    void Apply(TArray<TWeakObjectPtr<USkeletalMeshComponent>>& Bodies, const FVector& Eye,
               const AActor* Partner, double Now);

private:
    TMap<TWeakObjectPtr<USkeletalMeshComponent>, double> ExactSince;
};
