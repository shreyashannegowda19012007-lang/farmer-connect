import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import '../../l10n/voice_hint_button.dart';
import 'auth_models.dart';
import 'auth_repository.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({
    super.key,
    required this.authRepository,
    required this.localeController,
    required this.onAuthenticated,
  });

  final AuthRepository authRepository;
  final AppLocaleController localeController;
  final void Function(TravellerUser user) onAuthenticated;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  String _mode = 'otp'; // otp | email | register
  bool _otpSent = false;
  bool _loading = false;
  String? _error;
  String? _devOtpHint;

  final _phoneCtrl = TextEditingController(text: '+919876543215');
  final _otpCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController(text: 'traveller@demo.com');
  final _passwordCtrl = TextEditingController(text: 'password123');

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _otpCtrl.dispose();
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    setState(() {
      _loading = true;
      _error = null;
      _devOtpHint = null;
    });
    try {
      final devOtp = await widget.authRepository.requestOtp(phone: _phoneCtrl.text);
      if (!mounted) return;
      setState(() {
        _otpSent = true;
        _devOtpHint = devOtp;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _verifyOtp() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await widget.authRepository.verifyOtp(
        phone: _phoneCtrl.text,
        code: _otpCtrl.text,
        name: _nameCtrl.text,
      );
      widget.onAuthenticated(user);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loginEmail() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await widget.authRepository.loginEmail(
        email: _emailCtrl.text,
        password: _passwordCtrl.text,
      );
      widget.onAuthenticated(user);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _register() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await widget.authRepository.registerTraveller(
        email: _emailCtrl.text,
        password: _passwordCtrl.text,
        name: _nameCtrl.text,
      );
      widget.onAuthenticated(user);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.localeController,
      builder: (context, _) {
        final t = widget.localeController.t;
        return Scaffold(
          appBar: AppBar(
            title: Text(t('app_title')),
            actions: [
              DropdownButton<AppLang>(
                value: widget.localeController.lang,
                underline: const SizedBox.shrink(),
                onChanged: (l) {
                  if (l != null) widget.localeController.setLang(l);
                },
                items: AppLang.values.map((l) => DropdownMenuItem(value: l, child: Text(l.label))).toList(),
              ),
              const SizedBox(width: 8),
            ],
          ),
          body: SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(20),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 440),
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  t('login_title'),
                                  style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
                                ),
                              ),
                              VoiceHintButton(
                                label: t('voice_hint'),
                                hintText: 'Sign in with Phone OTP or Email to book fresh produce along your drive.',
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          SegmentedButton<String>(
                            segments: const [
                              ButtonSegment(value: 'otp', label: Text('Phone OTP')),
                              ButtonSegment(value: 'email', label: Text('Email')),
                              ButtonSegment(value: 'register', label: Text('Sign Up')),
                            ],
                            selected: {_mode},
                            onSelectionChanged: (s) {
                              setState(() {
                                _mode = s.first;
                                _error = null;
                              });
                            },
                          ),
                          const SizedBox(height: 14),
                          if (_error != null)
                            Container(
                              margin: const EdgeInsets.only(bottom: 12),
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFF1F0),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
                            ),
                          if (_devOtpHint != null)
                            Container(
                              margin: const EdgeInsets.only(bottom: 12),
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFFBE6),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text('Sandbox Dev OTP: $_devOtpHint'),
                            ),
                          if (_mode == 'otp') ...[
                            TextField(
                              key: const Key('trav_phone_input'),
                              controller: _phoneCtrl,
                              keyboardType: TextInputType.phone,
                              decoration: const InputDecoration(labelText: 'Mobile (+91...)'),
                            ),
                            const SizedBox(height: 12),
                            if (_otpSent) ...[
                              TextField(
                                key: const Key('trav_otp_input'),
                                controller: _otpCtrl,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(labelText: '6-Digit OTP'),
                              ),
                              const SizedBox(height: 12),
                              ElevatedButton(
                                key: const Key('trav_verify_otp_btn'),
                                onPressed: _loading ? null : _verifyOtp,
                                child: Text(_loading ? '...' : 'Verify & Sign In'),
                              ),
                            ] else
                              ElevatedButton(
                                key: const Key('trav_send_otp_btn'),
                                onPressed: _loading ? null : _sendOtp,
                                child: Text(_loading ? '...' : 'Send OTP'),
                              ),
                          ] else if (_mode == 'email') ...[
                            TextField(
                              key: const Key('trav_email_input'),
                              controller: _emailCtrl,
                              decoration: const InputDecoration(labelText: 'Email Address'),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              key: const Key('trav_password_input'),
                              controller: _passwordCtrl,
                              obscureText: true,
                              decoration: const InputDecoration(labelText: 'Password'),
                            ),
                            const SizedBox(height: 14),
                            ElevatedButton(
                              key: const Key('trav_email_login_btn'),
                              onPressed: _loading ? null : _loginEmail,
                              child: Text(_loading ? '...' : 'Sign In'),
                            ),
                          ] else ...[
                            TextField(
                              controller: _nameCtrl,
                              decoration: const InputDecoration(labelText: 'Full Name'),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _emailCtrl,
                              decoration: const InputDecoration(labelText: 'Email Address'),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _passwordCtrl,
                              obscureText: true,
                              decoration: const InputDecoration(labelText: 'Password (8+ chars)'),
                            ),
                            const SizedBox(height: 14),
                            ElevatedButton(
                              onPressed: _loading ? null : _register,
                              child: Text(_loading ? '...' : 'Create Traveller Account'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
