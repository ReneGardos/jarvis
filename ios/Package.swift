// swift-tools-version: 6.0
// Jarvis til iPhone og iPad – bygges og installeres med xtool (https://xtool.sh), se README.md.

import PackageDescription

let package = Package(
    name: "Jarvis",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "Jarvis", targets: ["Jarvis"]),
        .library(name: "JarvisWidget", targets: ["JarvisWidget"]),
    ],
    targets: [
        .target(name: "Jarvis"),
        .target(name: "JarvisWidget"),
    ],
    swiftLanguageModes: [.v5]
)
