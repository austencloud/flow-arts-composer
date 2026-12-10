using UnrealBuildTool;
public class FlowFest : ModuleRules
{
    public FlowFest(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "FlowArtsRuntime", "AnimationCore", "InputCore", "ProceduralMeshComponent", "Json", "JsonUtilities", "AssetRegistry", "Slate", "SlateCore", "DynamicWind", "RenderCore", "Niagara" });
        // Jam polish: the jam slice's loading screen (UMG) and its stat unit readout (RHI).
        PrivateDependencyModuleNames.AddRange(new[] { "UMG", "RHI" });
        // DynamicWindSubsystem.h includes the plugin's Internal log header, which only engine modules see by default.
        PrivateIncludePaths.Add(System.IO.Path.Combine(EngineDirectory, "Plugins", "Experimental", "DynamicWind", "Source", "DynamicWind", "Internal"));
        // UE 5.9: DynamicWindData.h includes "Shared/DynamicWindCommon.h" from the plugin's Shaders folder, which only the plugin itself sees. 5.8 has no such folder.
        string DynamicWindShaders = System.IO.Path.Combine(EngineDirectory, "Plugins", "Experimental", "DynamicWind", "Shaders");
        if (System.IO.Directory.Exists(System.IO.Path.Combine(DynamicWindShaders, "Shared"))) PrivateIncludePaths.Add(DynamicWindShaders);
    }
}
