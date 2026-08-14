import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Golden-Hour identity — warm, editorial, human.
class GlowGoColors {
  static const ivory = Color(0xFFFBF6EE);
  static const ivoryDeep = Color(0xFFF3EAD9);
  static const espresso = Color(0xFF241A12);
  static const espressoSoft = Color(0xFF6B5D4F);
  static const amber = Color(0xFFF2A33C);
  static const amberDeep = Color(0xFFD97E1E);
  static const coral = Color(0xFFFF6B4A);
  static const coralDeep = Color(0xFFE04A2A);
  static const sage = Color(0xFF7C9A6D);
  static const cream = Color(0xFFFFFDF8);
  static const gold = Color(0xFFE8C468);
}

/// Shared theme so every screen stays on-identity.
ThemeData glowGoTheme() {
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: ColorScheme.fromSeed(
      seedColor: GlowGoColors.amber,
      primary: GlowGoColors.amber,
      secondary: GlowGoColors.coral,
      surface: GlowGoColors.ivory,
      onSurface: GlowGoColors.espresso,
    ),
    scaffoldBackgroundColor: GlowGoColors.ivory,
  );

  final display = GoogleFonts.fraunces(
    color: GlowGoColors.espresso,
    fontWeight: FontWeight.w600,
  );
  final body = GoogleFonts.outfit(
    color: GlowGoColors.espresso,
  );

  return base.copyWith(
    textTheme: base.textTheme.copyWith(
      displaySmall: display.copyWith(fontSize: 34, height: 1.1),
      headlineMedium: display.copyWith(fontSize: 26, height: 1.15),
      headlineSmall: display.copyWith(fontSize: 22, height: 1.2),
      titleLarge: display.copyWith(fontSize: 19, height: 1.25),
      titleMedium: body.copyWith(fontSize: 16, fontWeight: FontWeight.w600),
      bodyLarge: body.copyWith(fontSize: 16, height: 1.45),
      bodyMedium: body.copyWith(fontSize: 14, height: 1.4),
      bodySmall: body.copyWith(fontSize: 12.5, height: 1.35, color: GlowGoColors.espressoSoft),
      labelLarge: body.copyWith(fontSize: 14, fontWeight: FontWeight.w600, letterSpacing: 0.2),
      labelMedium: body.copyWith(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 0.2),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: GlowGoColors.ivory,
      foregroundColor: GlowGoColors.espresso,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: display.copyWith(fontSize: 22),
    ),
    cardTheme: CardThemeData(
      color: GlowGoColors.cream,
      elevation: 0,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      margin: EdgeInsets.zero,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: GlowGoColors.coral,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(54),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: body.copyWith(fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: GlowGoColors.espresso,
        side: const BorderSide(color: GlowGoColors.espressoSoft, width: 1.2),
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: body.copyWith(fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: GlowGoColors.coralDeep,
        textStyle: body.copyWith(fontSize: 14, fontWeight: FontWeight.w600),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      hintStyle: body.copyWith(color: GlowGoColors.espressoSoft.withValues(alpha: 0.7)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: GlowGoColors.ivoryDeep),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: GlowGoColors.ivoryDeep),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: GlowGoColors.amber, width: 1.6),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: GlowGoColors.ivoryDeep,
      selectedColor: GlowGoColors.amber,
      side: BorderSide.none,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(30)),
      labelStyle: body.copyWith(fontSize: 13, fontWeight: FontWeight.w600, color: GlowGoColors.espresso),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    ),
    dividerTheme: const DividerThemeData(color: GlowGoColors.ivoryDeep, thickness: 1),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: GlowGoColors.espresso,
      contentTextStyle: body.copyWith(color: GlowGoColors.ivory),
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: GlowGoColors.cream,
      indicatorColor: GlowGoColors.amber.withValues(alpha: 0.35),
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      height: 68,
      labelTextStyle: WidgetStatePropertyAll(
        body.copyWith(fontSize: 12, fontWeight: FontWeight.w600),
      ),
    ),
  );
}
