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
    return OutlinedButton.icon(
      onPressed: () {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(content: Text(hintText), duration: const Duration(seconds: 4)),
          );
      },
      icon: const Icon(Icons.volume_up, size: 17),
      label: Text(label),
    );
  }
}
