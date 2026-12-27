plugins {
    id("com.android.application")
}

android {
    namespace = "com.myavspace.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.myavspace.app"  // placeholder: confirm before any signing key is made
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "0.1-prototype"
    }

    buildTypes {
        release { isMinifyEnabled = false }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // PostMessage for TWA needs androidx.browser 1.6.0-alpha02 or later.
    implementation("androidx.browser:browser:1.8.0")
    testImplementation("junit:junit:4.13.2")
}
