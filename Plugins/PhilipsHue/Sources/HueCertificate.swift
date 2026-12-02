import Foundation
import HomeswiftNetwork

/// The CAs that sign Hue Bridges' certificates, as Philips publishes them (developers.meethue.com, "Using HTTPS"; the same
/// in openHAB's `huebridge_cacert.pem`, Signify's Entertainment SDK, openhue-go and hb-hue-tools): `root-bridge`, which
/// signs every bridge on firmware 1948086000 and later (CLIP v2, which this plugin speaks, needs no older), and
/// `Hue Root CA 01`, published in 2025 for the bridges after. A bridge's certificate names its bridge ID (its CN and
/// SAN, upper or lower case), not its address.
///
/// Checked by the CA and the ID rather than pinned: a firmware update gives the bridge a new certificate, and a pin of the
/// old one left it unreachable, with no Setup able to pair it again.
enum HueCertificate {
    static let rootsPEM = """
        -----BEGIN CERTIFICATE-----
        MIICMjCCAdigAwIBAgIUO7FSLbaxikuXAljzVaurLXWmFw4wCgYIKoZIzj0EAwIw
        OTELMAkGA1UEBhMCTkwxFDASBgNVBAoMC1BoaWxpcHMgSHVlMRQwEgYDVQQDDAty
        b290LWJyaWRnZTAiGA8yMDE3MDEwMTAwMDAwMFoYDzIwMzgwMTE5MDMxNDA3WjA5
        MQswCQYDVQQGEwJOTDEUMBIGA1UECgwLUGhpbGlwcyBIdWUxFDASBgNVBAMMC3Jv
        b3QtYnJpZGdlMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEjNw2tx2AplOf9x86
        aTdvEcL1FU65QDxziKvBpW9XXSIcibAeQiKxegpq8Exbr9v6LBnYbna2VcaK0G22
        jOKkTqOBuTCBtjAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIBhjAdBgNV
        HQ4EFgQUZ2ONTFrDT6o8ItRnKfqWKnHFGmQwdAYDVR0jBG0wa4AUZ2ONTFrDT6o8
        ItRnKfqWKnHFGmShPaQ7MDkxCzAJBgNVBAYTAk5MMRQwEgYDVQQKDAtQaGlsaXBz
        IEh1ZTEUMBIGA1UEAwwLcm9vdC1icmlkZ2WCFDuxUi22sYpLlwJY81Wrqy11phcO
        MAoGCCqGSM49BAMCA0gAMEUCIEBYYEOsa07TH7E5MJnGw557lVkORgit2Rm1h3B2
        sFgDAiEA1Fj/C3AN5psFMjo0//mrQebo0eKd3aWRx+pQY08mk48=
        -----END CERTIFICATE-----
        -----BEGIN CERTIFICATE-----
        MIIBzDCCAXOgAwIBAgICEAAwCgYIKoZIzj0EAwIwPDELMAkGA1UEBhMCTkwxFDAS
        BgNVBAoMC1NpZ25pZnkgSHVlMRcwFQYDVQQDDA5IdWUgUm9vdCBDQSAwMTAgFw0y
        NTAyMjUwMDAwMDBaGA8yMDUwMTIzMTIzNTk1OVowPDELMAkGA1UEBhMCTkwxFDAS
        BgNVBAoMC1NpZ25pZnkgSHVlMRcwFQYDVQQDDA5IdWUgUm9vdCBDQSAwMTBZMBMG
        ByqGSM49AgEGCCqGSM49AwEHA0IABFfOO0jfSAUXGQ9kjEDzyBrcMQ3ItyA5krE+
        cyvb1Y3xFti7KlAad8UOnAx0FBLn7HZrlmIwm1QnX0fK3LPM13mjYzBhMB0GA1Ud
        DgQWBBTF1pSpsCASX/z0VHLigxU2CAaqoTAfBgNVHSMEGDAWgBTF1pSpsCASX/z0
        VHLigxU2CAaqoTAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIBBjAKBggq
        hkjOPQQDAgNHADBEAiAk7duT+IHbOGO4UUuGLAEpyYejGZK9Z7V9oSfnvuQ5BQIg
        IYSgwwxHXm73/JgcU9lAM6c8Bmu3UE3kBIUwBs1qXFw=
        -----END CERTIFICATE-----
        """

    /// The roots' SHA-256 fingerprints, in order: the tests check the PEM against them.
    static let rootFingerprints = [
        "F0:BD:8E:65:09:E8:2F:77:4D:63:BC:00:9D:53:88:C9:69:FE:3D:CF:7D:6D:54:1D:63:51:B7:2B:89:8D:8A:CF",
        "D8:B8:94:48:B2:AF:8E:16:76:18:5A:C0:72:19:EE:9D:CB:C8:F0:1C:12:2A:02:6A:2A:4B:7B:5C:FE:03:28:B8",
    ]

    /// A certificate of Philips' bridge CAs; with the bridge's ID, one that names it (sent as SNI too). Without, any Hue
    /// Bridge: Setup's, before the ID is known, whose link button the person presses on the bridge itself.
    static func tls(bridgeID: String?) -> HTTPClient.TLS {
        let id = bridgeID?.trimmingCharacters(in: .whitespaces).uppercased()
        return .authority(pem: rootsPEM, serverName: id.flatMap { $0.isEmpty ? nil : $0 })
    }
}
