# iOS App Store & Info.plist Privacy Configuration — Farmer Connect (Traveller App)

- **Bundle ID**: `in.farmerconnect.traveller`
- **In-app Account Deletion**: AppBar -> Privacy & Account Data (`POST /api/users/me/delete-account`)
- **Required `Info.plist` Usage Descriptions**:
  - `NSLocationWhenInUseUsageDescription`: "Used to discover fresh produce pickup stops within your chosen detour along your highway trip."
  - `NSCameraUsageDescription`: "Optional camera access for uploading dispute or support photos."
- **`PrivacyInfo.xcprivacy` Declarations**:
  - Standard Keychain & UserDefaults API reason codes (`CA92.1`).
