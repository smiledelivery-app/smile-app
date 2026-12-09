const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

module.exports = function withAndroidR8Optimization(config) {
  config = withGradleProperties(config, config => {
    const settings = [
      ['android.enableProguardInReleaseBuilds', 'true'],
      ['android.enableShrinkResourcesInReleaseBuilds', 'true'],
    ];
    for (const [key, value] of settings) {
      const existing = config.modResults.find(item => item.type === 'property' && item.key === key);
      if (existing) existing.value = value;
      else config.modResults.push({ type: 'property', key, value });
    }
    return config;
  });

  return withAppBuildGradle(config, config => {
    if (config.modResults.language !== 'groovy') {
      throw new Error('Android R8 optimization expects the Expo Groovy Gradle template.');
    }
    const current = config.modResults.contents;
    const optimized = current.replace(
      /getDefaultProguardFile\(["']proguard-android\.txt["']\)/,
      'getDefaultProguardFile("proguard-android-optimize.txt")',
    );
    if (optimized === current && !current.includes('proguard-android-optimize.txt')) {
      throw new Error('Could not enable the optimized Android ProGuard rules for R8.');
    }
    config.modResults.contents = optimized;
    return config;
  });
};
