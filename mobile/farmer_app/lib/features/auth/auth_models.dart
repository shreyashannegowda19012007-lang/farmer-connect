class FarmerUser {
  const FarmerUser({
    required this.id,
    required this.name,
    required this.role,
    this.email,
    this.phone,
    this.phoneVerified = false,
    this.location,
    this.verificationStatus = 'UNVERIFIED',
  });

  final String id;
  final String name;
  final String role;
  final String? email;
  final String? phone;
  final bool phoneVerified;
  final String? location;
  final String verificationStatus;

  factory FarmerUser.fromJson(Map<String, dynamic> json) {
    return FarmerUser(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? 'Farmer').toString(),
      role: (json['role'] ?? 'FARMER').toString(),
      email: json['email']?.toString(),
      phone: json['phone']?.toString(),
      phoneVerified: json['phoneVerified'] == true,
      location: json['location']?.toString(),
      verificationStatus: (json['verificationStatus'] ?? 'UNVERIFIED').toString(),
    );
  }
}
