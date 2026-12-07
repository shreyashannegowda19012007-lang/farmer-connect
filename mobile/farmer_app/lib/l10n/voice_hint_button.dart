import 'package:flutter/material.dart';

class VoiceHintButton extends StatelessWidget {
  const VoiceHintButton({
    super.key,
    required this.hintText,
    required this.label,
  });

  final String hintText;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: '$label: $hintText',
      child: OutlinedButton.icon(
        onPressed: () {
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
            ..showSnackBar(
              SnackBar(
                content: Text(hintText),
                duration: const Duration(seconds: 4),
              ),
            );
        },
        icon: const Icon(Icons.volume_up, size: 18),
        label: Text(label),
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(64, 36),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        ),
      ),
    );
  }
}
