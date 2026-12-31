plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.kapt")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "gov.election.relay"
    compileSdk = 34

    defaultConfig {
        applicationId = "gov.election.relay"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        // Fill these in before a live window. Empty values fail closed:
        // segments stay on disk, MQTT stays quiet, players show an empty bay.
        buildConfigField("String", "COGNITO_REGION", "\"eu-west-2\"")
        buildConfigField("String", "COGNITO_USER_POOL_ID", "\"eu-west-2_UAzTt8pmr\"")
        buildConfigField("String", "COGNITO_CLIENT_ID", "\"7q3s59t7227nnvvt7oqthqrgrq\"")
        buildConfigField("String", "COGNITO_IDENTITY_POOL_ID", "\"eu-west-2:2897c87c-5c14-42ca-8cc8-2a5e8daccbde\"")
        buildConfigField("String", "IOT_ENDPOINT", "\"a2opug5j0z72z9-ats.iot.eu-west-2.amazonaws.com\"")
        buildConfigField("String", "PRESIGN_URL", "\"lt1a7cpat7.execute-api.eu-west-2.amazonaws.com/presign\"")
        buildConfigField("String", "REGISTER_DEVICE_URL", "\"https://lt1a7cpat7.execute-api.eu-west-2.amazonaws.com/register-device\"")
        buildConfigField("String", "PRIMARY_HLS", "\"https://d3scbtqxbtx1u3.cloudfront.net/live\"")
        buildConfigField("String", "SECONDARY_HLS", "\"https://d3scbtqxbtx1u3.cloudfront.net/live\"")
        buildConfigField("String", "CHAT_FEED_URL", "\"https://d3scbtqxbtx1u3.cloudfront.net/chat/chat_feed.json\"")
        buildConfigField("String", "JURISDICTION_REGISTRY_BASE_URL", "\"https://d3scbtqxbtx1u3.cloudfront.net\"")
        buildConfigField("String", "DESK_URL", "\"https://2millioneyes.com\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.10"
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/DEPENDENCIES",
                "META-INF/LICENSE",
                "META-INF/LICENSE.txt",
                "META-INF/license.txt",
                "META-INF/NOTICE",
                "META-INF/NOTICE.txt",
                "META-INF/notice.txt",
                "META-INF/INDEX.LIST",
                "META-INF/AL2.0",
                "META-INF/LGPL2.1",
                "META-INF/io.netty.versions.properties",
            )
        }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.02.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.8.2")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.7.0")
    implementation("androidx.lifecycle:lifecycle-service:2.7.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.7.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.7.0")
    implementation("androidx.core:core-ktx:1.12.0")

    val camerax = "1.3.1"
    implementation("androidx.camera:camera-core:$camerax")
    implementation("androidx.camera:camera-camera2:$camerax")
    implementation("androidx.camera:camera-lifecycle:$camerax")
    implementation("androidx.camera:camera-video:$camerax")
    implementation("androidx.camera:camera-view:$camerax")

    val media3 = "1.2.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    implementation("androidx.media3:media3-common:$media3")

    implementation(platform("com.squareup.okhttp3:okhttp-bom:4.12.0"))
    implementation("com.squareup.okhttp3:okhttp")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.6.3")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    val room = "2.6.1"
    implementation("androidx.room:room-runtime:$room")
    implementation("androidx.room:room-ktx:$room")
    kapt("androidx.room:room-compiler:$room")

    implementation("com.google.android.gms:play-services-location:21.2.0")

    val aws = "2.75.2"
    implementation("com.amazonaws:aws-android-sdk-core:$aws")
    implementation("com.amazonaws:aws-android-sdk-cognitoidentityprovider:$aws")
    implementation("com.amazonaws:aws-android-sdk-iot:$aws")
}
