const raw = import.meta.glob(
  ["../../android/app/src/main/**/*.{kt,xml}", "../../android/app/build.gradle.kts"],
  { eager: true, query: "?raw", import: "default" },
) as Record<string, string>;

function code(suffix: string) {
  const needle = suffix.replaceAll("\\", "/");
  const hit = Object.entries(raw).find(([path]) => path.replaceAll("\\", "/").endsWith(needle));
  return hit?.[1] ?? `// ${suffix} is not in this copy of the website.\n// Download the Android project for the full file.\n`;
}

export type SourceFile = {
  id: string;
  group: string;
  path: string;
  code: string;
};

export const sources: SourceFile[] = [
  { id: "cognito", group: "Auth", path: "data/auth/CognitoAuthManager.kt", code: code("data/auth/CognitoAuthManager.kt") },
  { id: "registrar", group: "Auth", path: "data/auth/DeviceRegistrar.kt", code: code("data/auth/DeviceRegistrar.kt") },
  { id: "units", group: "Jurisdiction", path: "data/jurisdiction/JurisdictionEntities.kt", code: code("data/jurisdiction/JurisdictionEntities.kt") },
  { id: "graph", group: "Jurisdiction", path: "data/jurisdiction/JurisdictionRepository.kt", code: code("data/jurisdiction/JurisdictionRepository.kt") },
  { id: "shard", group: "Jurisdiction", path: "data/jurisdiction/JurisdictionShard.kt", code: code("data/jurisdiction/JurisdictionShard.kt") },
  { id: "fence", group: "Jurisdiction", path: "data/jurisdiction/WardFence.kt", code: code("data/jurisdiction/WardFence.kt") },
  { id: "signup", group: "Jurisdiction", path: "ui/signup/SignupViewModel.kt", code: code("ui/signup/SignupViewModel.kt") },
  { id: "http", group: "Network", path: "data/network/OkHttpExtensions.kt", code: code("data/network/OkHttpExtensions.kt") },
  { id: "vitals", group: "Network", path: "data/telemetry/DeviceVitals.kt", code: code("data/telemetry/DeviceVitals.kt") },
  { id: "uploader", group: "Ingest", path: "domain/broadcaster/VideoChunkUploader.kt", code: code("domain/broadcaster/VideoChunkUploader.kt") },
  { id: "transmux", group: "Ingest", path: "domain/broadcaster/MpegTsTransmuxer.kt", code: code("domain/broadcaster/MpegTsTransmuxer.kt") },
  { id: "service", group: "Broadcast", path: "ui/broadcaster/CameraBroadcastService.kt", code: code("ui/broadcaster/CameraBroadcastService.kt") },
  { id: "player", group: "Receiver", path: "ui/receiver/LowLatencyStreamPlayer.kt", code: code("ui/receiver/LowLatencyStreamPlayer.kt") },
  { id: "viewer", group: "Receiver", path: "ui/viewer/GlobalViewerViewModel.kt", code: code("ui/viewer/GlobalViewerViewModel.kt") },
  { id: "main", group: "Shell", path: "MainActivity.kt", code: code("/MainActivity.kt") },
  { id: "manifest", group: "Shell", path: "AndroidManifest.xml", code: code("AndroidManifest.xml") },
  { id: "gradle", group: "Shell", path: "app/build.gradle.kts", code: code("build.gradle.kts") },
];
