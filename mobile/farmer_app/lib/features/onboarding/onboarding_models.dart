class FarmerProfileModel {
  const FarmerProfileModel({
    required this.displayName,
    required this.preferredLanguage,
    required this.village,
    required this.district,
    required this.state,
    required this.pincode,
    this.upiId,
    this.bankAccountLast4,
    this.ifscCode,
  });

  final String displayName;
  final String preferredLanguage;
  final String village;
  final String district;
  final String state;
  final String pincode;
  final String? upiId;
  final String? bankAccountLast4;
  final String? ifscCode;

  factory FarmerProfileModel.fromJson(Map<String, dynamic> json) {
    return FarmerProfileModel(
      displayName: (json['displayName'] ?? '').toString(),
      preferredLanguage: (json['preferredLanguage'] ?? 'en').toString(),
      village: (json['village'] ?? '').toString(),
      district: (json['district'] ?? '').toString(),
      state: (json['state'] ?? '').toString(),
      pincode: (json['pincode'] ?? '').toString(),
      upiId: json['upiId']?.toString(),
      bankAccountLast4: json['bankAccountLast4']?.toString(),
      ifscCode: json['ifscCode']?.toString(),
    );
  }
}

class FarmPlotModel {
  const FarmPlotModel({
    required this.id,
    required this.name,
    required this.address,
    required this.latitude,
    required this.longitude,
  });

  final String id;
  final String name;
  final String address;
  final double latitude;
  final double longitude;

  factory FarmPlotModel.fromJson(Map<String, dynamic> json) {
    return FarmPlotModel(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      address: (json['address'] ?? '').toString(),
      latitude: (json['latitude'] as num?)?.toDouble() ?? 0,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 0,
    );
  }
}

class KycDocModel {
  const KycDocModel({
    required this.id,
    required this.docType,
    required this.mimeType,
    required this.status,
  });

  final String id;
  final String docType;
  final String mimeType;
  final String status;

  factory KycDocModel.fromJson(Map<String, dynamic> json) {
    return KycDocModel(
      id: (json['id'] ?? '').toString(),
      docType: (json['docType'] ?? '').toString(),
      mimeType: (json['mimeType'] ?? '').toString(),
      status: (json['status'] ?? 'UPLOADED').toString(),
    );
  }
}

class OnboardingSnapshot {
  const OnboardingSnapshot({
    required this.phoneVerified,
    required this.profileComplete,
    required this.farmMapped,
    required this.kycDocumentsUploaded,
    required this.verificationStatus,
    this.rejectionReason,
    this.kycProviderMode = 'SANDBOX',
    this.profile,
    this.farms = const [],
    this.documents = const [],
  });

  final bool phoneVerified;
  final bool profileComplete;
  final bool farmMapped;
  final bool kycDocumentsUploaded;
  final String verificationStatus;
  final String? rejectionReason;
  final String kycProviderMode;
  final FarmerProfileModel? profile;
  final List<FarmPlotModel> farms;
  final List<KycDocModel> documents;

  factory OnboardingSnapshot.fromJson(Map<String, dynamic> json) {
    final profileJson = json['profile'] as Map<String, dynamic>?;
    final rawFarms = (json['farms'] as List?) ?? const [];
    final rawDocs = (json['documents'] as List?) ?? const [];

    return OnboardingSnapshot(
      phoneVerified: json['phoneVerified'] == true,
      profileComplete: json['profileComplete'] == true,
      farmMapped: json['farmMapped'] == true,
      kycDocumentsUploaded: json['kycDocumentsUploaded'] == true,
      verificationStatus: (json['verificationStatus'] ?? 'UNVERIFIED').toString(),
      rejectionReason: json['rejectionReason']?.toString(),
      kycProviderMode: (json['kycProviderMode'] ?? 'SANDBOX').toString(),
      profile: profileJson != null ? FarmerProfileModel.fromJson(profileJson) : null,
      farms: rawFarms.map((e) => FarmPlotModel.fromJson(e as Map<String, dynamic>)).toList(),
      documents: rawDocs.map((e) => KycDocModel.fromJson(e as Map<String, dynamic>)).toList(),
    );
  }
}
