#include "FlowFestClearanceBudget.h"
#include "FlowFestAnimInstance.h"
#include "FlowFestPropComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "GameFramework/Actor.h"

void FFlowFestClearanceBudget::Apply(TArray<TWeakObjectPtr<USkeletalMeshComponent>>& Bodies,
                                     const FVector& Eye, const AActor* Partner, double Now)
{
    struct FSpinner { USkeletalMeshComponent* Body; UFlowFestAnimInstance* Anim; float Score; bool bHeld; };
    TArray<FSpinner> Spinners;
    TMap<TWeakObjectPtr<USkeletalMeshComponent>, double> NextExact;
    ExactBodies = SkippedBodies = 0;
    Bodies.RemoveAll([](const TWeakObjectPtr<USkeletalMeshComponent>& Body) { return !Body.IsValid(); });
    const auto MakeExact = [&](USkeletalMeshComponent* Body, UFlowFestAnimInstance* Anim)
    {
        const double* Since = ExactSince.Find(Body);
        if (!Since) ++ExactSwitches;
        NextExact.Add(Body, Since ? *Since : Now);
        Anim->SetClearanceBudget(EFlowFestClearanceBudget::Exact);
        ++ExactBodies;
    };
    for (const TWeakObjectPtr<USkeletalMeshComponent>& Weak : Bodies)
    {
        USkeletalMeshComponent* Body = Weak.Get();
        UFlowFestAnimInstance* Anim = Cast<UFlowFestAnimInstance>(Body->GetAnimInstance());
        if (!Anim) continue;
        const UFlowFestPropComponent* Prop = Body->GetOwner()->FindComponentByClass<UFlowFestPropComponent>();
        if (!Prop || !Prop->HasVisibleGrip())
        {
            Anim->SetClearanceBudget(EFlowFestClearanceBudget::Skip);
            ++SkippedBodies;
            continue;
        }
        if (Partner && Body->GetOwner() == Partner)
        {
            MakeExact(Body, Anim);
            continue;
        }
        const double* Since = ExactSince.Find(Body);
        const float Distance = FVector::Dist(Eye, Body->Bounds.Origin);
        const bool bHeld = Since && Now - *Since < 6.0;
        if (!bHeld && Distance > (Since ? 1200.f : 900.f))
        {
            if (Since) ++ExactSwitches;
            Anim->SetClearanceBudget(EFlowFestClearanceBudget::Capsules);
            continue;
        }
        Spinners.Add({Body, Anim, Distance * (Since ? .6f : 1.f), bHeld});
    }
    // Held bodies first, then nearest.
    Spinners.Sort([](const FSpinner& A, const FSpinner& B) { return A.bHeld != B.bHeld ? A.bHeld : A.Score < B.Score; });
    for (int32 Index = 0; Index < Spinners.Num(); ++Index)
    {
        if (Index < ExactLimit)
        {
            MakeExact(Spinners[Index].Body, Spinners[Index].Anim);
            continue;
        }
        if (ExactSince.Contains(Spinners[Index].Body)) ++ExactSwitches;
        Spinners[Index].Anim->SetClearanceBudget(EFlowFestClearanceBudget::Capsules);
    }
    ExactSince = MoveTemp(NextExact);
}
