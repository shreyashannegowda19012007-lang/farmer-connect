class TravellerUser {
  const TravellerUser({
    required this.id,
    required this.name,
    required this.role,
    this.email,
    this.phone,
    this.location,
  });

  final String id;
  final String name;
  final String role;
  final String? email;
  final String? phone;
  final String? location;

  factory TravellerUser.fromJson(Map<String, dynamic> json) {
    return TravellerUser(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? 'Traveller').toString(),
      role: (json['role'] ?? 'TRAVELLER').toString(),
      email: json['email']?.toString(),
      phone: json['phone']?.toString(),
      location: json['location']?.toString(),
    );
  }
}

class TravellerProfileModel {
  const TravellerProfileModel({
    required this.displayName,
    required this.preferredLanguage,
    required this.defaultVehicleType,
    this.vehicleNumber,
    this.emergencyContact,
  });

  final String displayName;
  final String preferredLanguage;
  final String defaultVehicleType;
  final String? vehicleNumber;
  final String? emergencyContact;

  factory TravellerProfileModel.fromJson(Map<String, dynamic> json) {
    return TravellerProfileModel(
      displayName: (json['displayName'] ?? '').toString(),
      preferredLanguage: (json['preferredLanguage'] ?? 'en').toString(),
      defaultVehicleType: (json['defaultVehicleType'] ?? 'SEDAN').toString(),
      vehicleNumber: json['vehicleNumber']?.toString(),
      emergencyContact: json['emergencyContact']?.toString(),
    );
  }
}
