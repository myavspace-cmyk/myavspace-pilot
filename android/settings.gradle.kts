// PROTOTYPE for review: not built in CI (no Android SDK there). Versions below are to confirm at first build.
pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "myavspace-android"
include(":app")
