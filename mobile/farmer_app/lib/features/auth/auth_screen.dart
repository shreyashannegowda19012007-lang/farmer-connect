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
  final void Function(FarmerUser user) onAuthenticated;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool _useOtp = true;
  bool _otpRequested = false;
  bool _loading = false;
  String? _error;
  String? _devOtpHint;

  final _phoneController = TextEditingController(text: '+91');
  final _otpController = TextEditingController();
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();

  @override
  void dispose() {
    _phoneController.dispose();
    _otpController.dispose();
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleRequestOtp() async {
    setState(() {
      _loading = true;
      _error = null;
      _devOtpHint = null;
    });
    try {
      final devOtp = await widget.authRepository.requestOtp(phone: _phoneController.text.trim());
      setState(() {
        _otpRequested = true;
        _devOtpHint = devOtp;
      });
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _handleVerifyOtp() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await widget.authRepository.verifyOtp(
        phone: _phoneController.text.trim(),
        otp: _otpController.text.trim(),
        name: _nameController.text.trim(),
      );
      widget.onAuthenticated(user);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _handleEmailLogin() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await widget.authRepository.loginEmail(
        email: _emailController.text.trim(),
        password: _passwordController.text,
      );
      widget.onAuthenticated(user);
    } catch (e) {
      setState(() => _error = e.toString());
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
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: DropdownButton<AppLang>(
                  value: widget.localeController.lang,
                  underline: const SizedBox.shrink(),
                  onChanged: (lang) {
                    if (lang != null) widget.localeController.setLang(lang);
                  },
                  items: AppLang.values
                      .map((l) => DropdownMenuItem(value: l, child: Text(l.label)))
                      .toList(),
                ),
              ),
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
                                hintText: _useOtp
                                    ? 'Enter your +91 mobile number and verify OTP to sign in.'
                                    : 'Enter your registered email and password to sign in.',
                              ),
                            ],
                          ),
                          const SizedBox(height: 16),
                          SegmentedButton<bool>(
                            segments: [
                              ButtonSegment(
                                value: true,
                                label: Text(t('login_otp_tab')),
                                icon: const Icon(Icons.sms_outlined),
                              ),
                              ButtonSegment(
                                value: false,
                                label: Text(t('login_email_tab')),
                                icon: const Icon(Icons.email_outlined),
                              ),
                            ],
                            selected: {_useOtp},
                            onSelectionChanged: (sel) {
                              setState(() {
                                _useOtp = sel.first;
                                _error = null;
                              });
                            },
                          ),
                          const SizedBox(height: 16),
                          if (_error != null) ...[
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFF1F0),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: const Color(0xFFFFCCC7)),
                              ),
                              child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
                            ),
                            const SizedBox(height: 12),
                          ],
                          if (_devOtpHint != null) ...[
                            Container(
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFFBE6),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: const Color(0xFFFFE58F)),
                              ),
                              child: Text('Sandbox Dev OTP: $_devOtpHint'),
                            ),
                            const SizedBox(height: 12),
                          ],
                          if (_useOtp) ...[
                            TextField(
                              key: const Key('phone_input'),
                              controller: _phoneController,
                              keyboardType: TextInputType.phone,
                              decoration: const InputDecoration(
                                labelText: 'Mobile Phone (+91...)',
                                prefixIcon: Icon(Icons.phone),
                              ),
                            ),
                            const SizedBox(height: 12),
                            if (_otpRequested) ...[
                              TextField(
                                key: const Key('otp_input'),
                                controller: _otpController,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  labelText: '6-Digit OTP',
                                  prefixIcon: Icon(Icons.lock_outline),
                                ),
                              ),
                              const SizedBox(height: 12),
                              TextField(
                                controller: _nameController,
                                decoration: const InputDecoration(
                                  labelText: 'Your Name (if first-time registration)',
                                  prefixIcon: Icon(Icons.person_outline),
                                ),
                              ),
                              const SizedBox(height: 16),
                              ElevatedButton(
                                key: const Key('verify_otp_btn'),
                                onPressed: _loading ? null : _handleVerifyOtp,
                                child: Text(_loading ? '...' : t('verify_otp')),
                              ),
                            ] else
                              ElevatedButton(
                                key: const Key('send_otp_btn'),
                                onPressed: _loading ? null : _handleRequestOtp,
                                child: Text(_loading ? '...' : t('send_otp')),
                              ),
                          ] else ...[
                            TextField(
                              key: const Key('email_input'),
                              controller: _emailController,
                              keyboardType: TextInputType.emailAddress,
                              decoration: const InputDecoration(
                                labelText: 'Email Address',
                                prefixIcon: Icon(Icons.email_outlined),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              key: const Key('password_input'),
                              controller: _passwordController,
                              obscureText: true,
                              decoration: const InputDecoration(
                                labelText: 'Password',
                                prefixIcon: Icon(Icons.lock_outline),
                              ),
                            ),
                            const SizedBox(height: 16),
                            ElevatedButton(
                              key: const Key('email_login_btn'),
                              onPressed: _loading ? null : _handleEmailLogin,
                              child: Text(_loading ? '...' : t('email_sign_in')),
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
