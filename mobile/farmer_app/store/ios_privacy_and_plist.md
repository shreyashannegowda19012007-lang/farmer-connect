# iOS App Store & Info.plist Privacy Configuration — Farmer Connect (Farmer App)

- **Bundle ID**: `in.farmerconnect.farmer`
- **App Privacy Nutrition Label**:
  - Financial Info & Identifiers linked to user (UPI/IFSC masked, tax invoices retained under statutory law)
  - In-app Account Deletion: Supported in AppBar -> Privacy & Account Data (`POST /api/users/me/delete-account`)
- **Required `Info.plist` Usage Descriptions**:
  - `NSLocationWhenInUseUsageDescription`: "Farmer Connect uses your farm or pickup point coordinates to match your produce with travellers along NH275."
  - `NSCameraUsageDescription`: "Camera access is used to capture fresh harvest photos, KYC documents, and handover QR codes."
  - `NSPhotoLibraryUsageDescription`: "Photo library access allows selecting produce listing photos."
- **`PrivacyInfo.xcprivacy` Declarations**:
  - `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1`), Secure Keychain storage via `flutter_secure_storage`.
