import Crypto
import Foundation
import Homeswift
import HomeswiftNetwork
import HomeswiftPlugin
import Logging
import NIOConcurrencyHelpers

/// The Developer Portal login: OAuth 2.0 authorization code with the app's Client ID and Secret, its
/// redirect caught by the callback server (`CallbackServer`) or pasted on the settings page.
enum DeveloperPortalOAuth {
    static let authorizationEndpoint = URL(string: "https://idp.onecta.daikineurope.com/v1/oidc/authorize")!
    static let tokenEndpoint = URL(string: "https://idp.onecta.daikineurope.com/v1/oidc/token")!
    static let revokeEndpoint = URL(string: "https://idp.onecta.daikineurope.com/v1/oidc/revoke")!
    static let scope = "openid onecta:basic.integration"

    /// The redirect URI registered in the portal: `https://<address>:<port>`.
    static func redirectURI(address: String, port: Int) -> String { "https://\(address):\(port)" }

    static func authorizationURL(clientID: String, redirectURI: String, state: String) -> String {
        authorizationEndpoint.absoluteString + "?" + URLEncoding.form([
            ("response_type", "code"), ("client_id", clientID), ("redirect_uri", redirectURI), ("scope", scope), ("state", state),
        ])
    }

    /// 32 random bytes in hex, for `state`.
    static func makeState() -> String {
        Secrets.hex(Secrets.randomBytes(32))
    }

    static func exchangeCode(_ code: String, clientID: String, clientSecret: String, redirectURI: String, http: DaikinHTTP) async throws -> TokenSet {
        try await requestToken([
            ("grant_type", "authorization_code"), ("code", code), ("redirect_uri", redirectURI), ("client_id", clientID), ("client_secret", clientSecret),
        ], context: "Authorization code exchange failed", http: http).withExpiresAt()
    }

    static func refresh(_ refreshToken: String, clientID: String, clientSecret: String, http: DaikinHTTP) async throws -> TokenSet {
        try await requestToken([
            ("grant_type", "refresh_token"), ("refresh_token", refreshToken), ("client_id", clientID), ("client_secret", clientSecret),
        ], context: "Token refresh failed", http: http)
    }

    static func revoke(_ refreshToken: String, clientID: String, clientSecret: String, http: DaikinHTTP) async throws {
        let response = try await http.postForm(revokeEndpoint, [
            ("token", refreshToken), ("token_type_hint", "refresh_token"), ("client_id", clientID), ("client_secret", clientSecret),
        ])
        guard response.isSuccess else { throw DaikinError("Token revocation failed: HTTP \(response.status)") }
    }

    private static func requestToken(_ fields: [(String, String)], context: String, http: DaikinHTTP) async throws -> TokenSet {
        let response = try await http.postForm(tokenEndpoint, fields)
        return try TokenResponse.parse(response, url: tokenEndpoint, context: context)
    }

    /// The token client of a configured Developer Portal app.
    static func client(file: TokenLocation, clientID: String, clientSecret: String, http: DaikinHTTP, onError: @escaping @Sendable (String) -> Void) -> TokenClient {
        TokenClient(file: file, onError: onError) { refreshToken in
            try await refresh(refreshToken, clientID: clientID, clientSecret: clientSecret, http: http)
        }
    }
}

/// The Onecta app's own login: Gigya (SAP Customer Data Cloud) with the account's email and password, then
/// OIDC with PKCE. 3000 API calls a day instead of 200, and the WebSocket.
///
/// The client's credentials are the app's; like the Homebridge plugin, the environment can override them.
struct MobileOAuth: Sendable {
    struct Settings: Sendable {
        var apiKey: String
        var clientID: String
        var clientSecret: String
        var redirectURI: String
        var gigyaBaseURL: String
        var tokenEndpoint: URL
        var scope: String

        static func fromEnvironment(_ environment: [String: String] = ProcessInfo.processInfo.environment) -> Settings {
            Settings(
                apiKey: environment["DAIKIN_API_KEY"] ?? "3_xRB3jaQ62bVjqXU1omaEsPDVYC0Twi1zfq1zHPu_5HFT0zWkDvZJS97Yw1loJnTm",
                clientID: environment["DAIKIN_CLIENT_ID"] ?? "FjS6T5oZHvzpZENIDybFRdtK",
                clientSecret: environment["DAIKIN_CLIENT_SECRET"] ?? "_yWGLBGUnQFrN-u7uIOAZhSBsJOfcnBs0IS87wTgUvUmnLnEOs4NQmaKagqZBpQpG0XYl07KeCx8XHHKxAn24w",
                redirectURI: environment["DAIKIN_REDIRECT_URI"] ?? "daikinunified://cdc/",
                gigyaBaseURL: environment["DAIKIN_GIGYA_BASE_URL"] ?? "https://cdc.daikin.eu",
                tokenEndpoint: environment["DAIKIN_IDP_TOKEN_ENDPOINT"].flatMap(URL.init(string:)) ?? DeveloperPortalOAuth.tokenEndpoint,
                scope: environment["DAIKIN_SCOPE"] ?? "openid onecta:onecta.application offline_access")
        }
    }

    static let maxAttempts = 3
    static let retryBaseDelay: Duration = .seconds(1)
    static let retryMaxDelay: Duration = .seconds(10)

    var email: String
    var password: String
    var http: DaikinHTTP
    var settings = Settings.fromEnvironment()
    /// Progress worth telling the user (a pending registration completed, a retry).
    var log: @Sendable (String) -> Void = { _ in }
    var sleep: @Sendable (Duration) async throws -> Void = { try await Task.sleep(for: $0) }

    /// Logs in from scratch and answers the token set (not stored: the caller keeps it).
    func authenticate() async throws -> TokenSet {
        try await runLoginFlow(allowRegistration: true)
    }

    /// One OAuth transaction: its own PKCE pair, OIDC context and cookies. Completing a pending registration leaves
    /// them stale, so the flow starts over once, and that second login never registers again.
    private func runLoginFlow(allowRegistration: Bool) async throws -> TokenSet {
        let verifier = Secrets.base64URL(Secrets.randomBytes(32))
        let challenge = Secrets.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        let context = try await oidcContext(challenge: challenge)
        let cookies = try await bootstrapGigya(context: context)
        guard let loginToken = try await login(cookies: cookies, allowRegistration: allowRegistration) else {
            log("Pending registration completed; restarting authentication with a fresh OAuth transaction...")
            return try await runLoginFlow(allowRegistration: false)
        }
        let code = try await authorize(context: context, loginToken: loginToken, cookies: cookies)
        return try await exchange(code: code, verifier: verifier)
    }

    func refresh(_ refreshToken: String) async throws -> TokenSet {
        try await idpToken([("grant_type", "refresh_token"), ("refresh_token", refreshToken)], context: "Token refresh failed")
    }

    // MARK: The steps

    private var oidcBase: String { "\(settings.gigyaBaseURL)/oidc/op/v1.0/\(settings.apiKey)" }

    /// Step 1: the OIDC authorize request redirects to the login page with a `context`.
    private func oidcContext(challenge: String) async throws -> String {
        let state = Secrets.hex(Secrets.randomBytes(16))
        let query = URLEncoding.form([
            ("client_id", settings.clientID), ("redirect_uri", settings.redirectURI), ("response_type", "code"), ("scope", settings.scope),
            ("code_challenge", challenge), ("code_challenge_method", "S256"), ("state", state),
        ])
        let response = try await request("GET", "\(oidcBase)/authorize?\(query)")
        if response.status == 302, let location = response.header("Location"), let context = URLQuery.match("context", in: location) {
            return context.removingPercentEncoding ?? context
        }
        throw DaikinError("Failed to get OIDC context")
    }

    /// Step 2: the Gigya SDK bootstrap hands out the cookies the login needs.
    private func bootstrapGigya(context: String) async throws -> String {
        let proxyURL = "https://id.daikin.eu/cdc/onecta/oidc/proxy.html?context=\(URLEncoding.uriComponent(context))&client_id=\(settings.clientID)"
            + "&mode=login&scope=\(URLEncoding.uriComponent(settings.scope))&gig_skipConsent=true"
        let query = URLEncoding.form([("apiKey", settings.apiKey), ("pageURL", proxyURL), ("sdk", "js_latest"), ("sdkBuild", "18305"), ("format", "json")])
        let response = try await request("GET", "\(settings.gigyaBaseURL)/accounts.webSdkBootstrap?\(query)", headers: [
            ("Accept", "*/*"), ("Origin", "https://id.daikin.eu"), ("Referer", "https://id.daikin.eu/"),
        ])
        var cookies: [String] = []
        for header in response.values(of: "Set-Cookie") {
            let pair = header.prefix { $0 != ";" }
            if let equals = pair.firstIndex(of: "="), equals != pair.startIndex, pair.index(after: equals) != pair.endIndex { cookies.append(String(pair)) }
        }
        cookies.append("gig_bootstrap_\(settings.apiKey)=cdc_ver4")
        return cookies.joined(separator: "; ")
    }

    private var sdkFields: [(String, String)] {
        [
            ("targetEnv", "jssdk"), ("include", "profile,data,emails,subscriptions,preferences,"), ("APIKey", settings.apiKey), ("source", "showScreenSet"),
            ("sdk", "js_latest"), ("authMode", "cookie"),
            ("pageURL", "https://id.daikin.eu/cdc/onecta/oidc/registration-login.html?gig_client_id=\(settings.clientID)"),
            ("sdkBuild", "18305"), ("format", "json"),
        ]
    }

    private func postHeaders(cookies: String) -> [(name: String, value: String)] {
        [("Content-Type", "application/x-www-form-urlencoded"), ("Origin", "https://id.daikin.eu"), ("Referer", "https://id.daikin.eu/"), ("Cookie", cookies)]
    }

    /// The browser fingerprint Gigya's risk engine expects with a login.
    private func riskContext() -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let parts = calendar.dateComponents([.hour, .minute, .second], from: Date())
        let time = "\(parts.hour ?? 0):\(String(format: "%02d", parts.minute ?? 0)):\(String(format: "%02d", parts.second ?? 0))"
        return #"{"b0":14063,"b1":[0,2,2,0],"b2":4,"b3":[],"b4":2,"b5":1,"b6":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)","b7":[],"b8":""#
            + time + #"","b9":0,"b10":{"state":"denied"},"b11":false,"b12":null,"b13":[5,"402|874|24",false,true]}"#
    }

    /// Step 3: the email and password, for a login token. An account with a pending registration (206001) is
    /// completed on the way, as the Onecta app does: the answer is then `nil`, for the caller to start over.
    private func login(cookies: String, allowRegistration: Bool) async throws -> String? {
        let fields = sdkFields + [
            ("loginID", email), ("password", password), ("sessionExpiration", "31536000"), ("includeUserInfo", "true"), ("loginMode", "standard"),
            ("lang", "en"), ("riskContext", riskContext()),
        ]
        let url = "\(settings.gigyaBaseURL)/accounts.login"
        let response = try await request("POST", url, headers: postHeaders(cookies: cookies), body: URLEncoding.form(fields))
        let result = try gigyaResult(response, url: url, context: "Login failed")
        if result.errorCode == CredentialsRejected.pendingRegistration {
            if let token = result.loginToken {
                log("Account has pending registration (206001), but Daikin issued a login token anyway.")
                return token
            }
            // Without a regToken there is nothing to complete, and a login still pending right after the registration
            // went through will not change by registering again: either way the same login cannot succeed.
            guard let regToken = result.regToken, allowRegistration else { throw CredentialsRejected.registrationPending() }
            log("Account has pending registration (206001). Attempting to complete registration automatically...")
            try await completeRegistration(regToken: regToken, result: result, cookies: cookies)
            return nil
        }
        if let rejected = result.rejection(context: "Login failed") { throw rejected }
        return try result.requireLoginToken(context: "Login failed")
    }

    /// Finishes the registration. Any login token in the answer belongs to the stale OAuth transaction and is not
    /// read: only success matters, since the caller starts over.
    private func completeRegistration(regToken: String, result: GigyaResult, cookies: String) async throws {
        let custom = result.json["data"]?["profile"]
        let country = DaikinSettings.nonEmpty(custom?["countryResidence"]) ?? "US"
        let language = DaikinSettings.nonEmpty(custom?["communicationLanguage"]) ?? "en"
        var firstName = DaikinSettings.nonEmpty(result.json["profile"]?["firstName"])
        var lastName = DaikinSettings.nonEmpty(result.json["profile"]?["lastName"])
        if firstName == nil || lastName == nil {
            let user = email.split(separator: "@", omittingEmptySubsequences: false).first.map(String.init) ?? ""
            let parts = user.split(whereSeparator: { $0 == "." || $0 == "_" || $0 == "-" }).map(String.init)
            let capitalized = { (part: String) in part.prefix(1).uppercased() + part.dropFirst() }
            firstName = firstName ?? (parts.first.map(capitalized) ?? "User")
            lastName = lastName ?? (parts.count > 1 ? capitalized(parts[parts.count - 1]) : "Account")
            log("Using derived name for registration: \(firstName!) \(lastName!). You can update your name in the Daikin Onecta app.")
        }
        log("Completing pending registration with countryResidence=\(country), communicationLanguage=\(language)")
        log("Note: Privacy notice consent (privacy.PrivacyNotice.onecta) will be accepted automatically.")
        let profile = JSONValue.object(["firstName": .string(firstName ?? "User"), "lastName": .string(lastName ?? "Account")]).text()
        let data = JSONValue.object(["profile": .object(["countryResidence": .string(country), "communicationLanguage": .string(language)])]).text()
        let preferences = #"{"privacy.PrivacyNotice.onecta":{"isConsentGranted":true}}"#
        let fields = sdkFields + [
            ("regToken", regToken), ("email", email), ("password", password), ("profile", profile), ("data", data), ("preferences", preferences),
            ("finalizeRegistration", "true"),
        ]
        let url = "\(settings.gigyaBaseURL)/accounts.register"
        let response = try await request("POST", url, headers: postHeaders(cookies: cookies), body: URLEncoding.form(fields))
        let registered = try gigyaResult(response, url: url, context: "Registration completion failed")
        // A refusal of the request (4xxxxx) will be the same next time: stop, rather than send the password twice a retry.
        if let rejected = registered.rejection(context: "Registration completion failed") {
            throw CredentialsRejected.registrationPending(rejected.message, gigyaErrorCode: rejected.gigyaErrorCode)
        }
        // So will a registration Daikin answers is still pending: it needs something this login does not have.
        if registered.errorCode == CredentialsRejected.pendingRegistration { throw CredentialsRejected.registrationPending() }
        try registered.requireSuccess(context: "Registration completion failed")
        log("Pending registration completed successfully.")
    }

    /// Step 4: the login token, for an authorization code (in the redirect to the app's scheme).
    private func authorize(context: String, loginToken: String, cookies: String) async throws -> String {
        let query = URLEncoding.form([("context", context), ("login_token", loginToken)])
        let response = try await request("GET", "\(oidcBase)/authorize/continue?\(query)", headers: [
            ("Cookie", "\(cookies); glt_\(settings.apiKey)=\(loginToken)"), ("Referer", "https://id.daikin.eu/"),
        ])
        if response.status == 302, let location = response.header("Location") {
            if let code = URLQuery.match("code", in: location) { return code }
            if let error = URLQuery.match("error", in: location) {
                let description = URLQuery.match("error_description", in: location) ?? error
                throw DaikinError("Authorization error: \(description.removingPercentEncoding ?? description)")
            }
        }
        throw DaikinError("Failed to get authorization code")
    }

    /// Step 5: the code and the PKCE verifier, for tokens.
    private func exchange(code: String, verifier: String) async throws -> TokenSet {
        try await idpToken([
            ("grant_type", "authorization_code"), ("code", code), ("redirect_uri", settings.redirectURI), ("code_verifier", verifier),
        ], context: "Token exchange failed")
    }

    /// A grant at the token endpoint, the client authenticating with HTTP Basic.
    private func idpToken(_ fields: [(String, String)], context: String) async throws -> TokenSet {
        let basic = Data("\(settings.clientID):\(settings.clientSecret)".utf8).base64EncodedString()
        let response = try await request("POST", settings.tokenEndpoint.absoluteString, headers: [
            ("Content-Type", "application/x-www-form-urlencoded"), ("Authorization", "Basic \(basic)"),
        ], body: URLEncoding.form(fields))
        return try TokenResponse.parse(response, url: settings.tokenEndpoint, context: context)
    }

    // MARK: Gigya answers

    struct GigyaResult {
        var json: JSONValue
        var errorCode: Int
        var regToken: String? { DaikinSettings.nonEmpty(json["regToken"]) }
        var loginToken: String? { DaikinSettings.nonEmpty(json["sessionInfo"]?["login_token"]) }

        private var detail: String {
            DaikinSettings.nonEmpty(json["errorMessage"]) ?? json["errorDetails"]?.stringValue ?? "undefined"
        }

        /// The credentials themselves were refused: a Gigya code from 400000 to 499999.
        func rejection(context: String) -> CredentialsRejected? {
            guard CredentialsRejected.isRequestError(errorCode) else { return nil }
            return CredentialsRejected(message: "\(context) (\(errorCode)): \(detail)", gigyaErrorCode: errorCode)
        }

        func requireSuccess(context: String) throws {
            if errorCode != 0 { throw DaikinError("\(context) (\(errorCode)): \(detail)") }
        }

        func requireLoginToken(context: String) throws -> String {
            try requireSuccess(context: context)
            guard let loginToken else { throw DaikinError("No login_token in \(context) response") }
            return loginToken
        }

        /// The names of the fields an answer needs and lacks, or that have another type than the login reads
        /// (`errorCode, sessionInfo.login_token`). Names only: the values can be tokens or personal data. A `null` is
        /// an absent field, as the login has always read it.
        static func invalidFields(_ json: JSONValue) -> [String] {
            guard case .object(let object) = json else { return ["(body)"] }
            var fields: [String] = []
            func optionalString(_ value: JSONValue?, _ name: String) {
                switch value {
                case nil, .null, .string: break
                default: fields.append(name)
                }
            }
            switch object["errorCode"] {
            case .number: break
            default: fields.append("errorCode")
            }
            optionalString(object["errorMessage"], "errorMessage")
            optionalString(object["errorDetails"], "errorDetails")
            optionalString(object["regToken"], "regToken")
            switch object["sessionInfo"] {
            case nil, .null: break
            case .object(let session): optionalString(session["login_token"], "sessionInfo.login_token")
            default: fields.append("sessionInfo")
            }
            return fields
        }

        /// The Gigya error of an answer that did not validate. Only `errorCode` and `errorMessage` are read.
        static func describeError(code: Int, _ json: JSONValue) -> String {
            "; Gigya error \(code)" + (json["errorMessage"]?.stringValue.flatMap { logExcerpt($0) }.map { ": \($0)" } ?? "")
        }
    }

    /// Gigya answers 200 for most failures and reports them in `errorCode`; anything else is a readable error.
    private func gigyaResult(_ response: HTTPResponse, url: String, context: String) throws -> GigyaResult {
        let target = URL(string: url) ?? settings.tokenEndpoint
        let json = try TokenResponse.json(response, url: target, context: context)
        let invalid = GigyaResult.invalidFields(json)
        let code = json["errorCode"]?.doubleValue.map(Self.errorCode)
        guard invalid.isEmpty, let code else {
            let message = "\(context): \(target.host ?? "") returned an unexpected response (HTTP \(response.status), "
                + "missing or malformed: \(invalid.joined(separator: ", "))\(code.map { GigyaResult.describeError(code: $0, json) } ?? ""))"
            // A refusal of the request (4xxxxx) stays one whatever else its answer holds: it is not sent again.
            if let code, CredentialsRejected.isRequestError(code) { throw CredentialsRejected(message: message, gigyaErrorCode: code) }
            throw DaikinError(message)
        }
        return GigyaResult(json: json, errorCode: code)
    }

    /// Gigya's code as an integer that never traps; anything but an exact 0 stays a failure (`errorCode !== 0`).
    static func errorCode(_ code: Double) -> Int {
        if code == 0 { return 0 }
        guard let integer = Int(saturating: code), integer != 0 else { return -1 }
        return integer
    }

    // MARK: Requests, with retries for transient network failures

    private func request(_ method: String, _ url: String, headers: [(name: String, value: String)] = [], body: String? = nil) async throws -> HTTPResponse {
        guard let target = URL(string: url) else { throw DaikinError("Invalid URL \(url)") }
        let host = target.host ?? url
        var attempt = 1
        while true {
            do {
                return try await http.send(method, target, headers: headers, body: body.map { Data($0.utf8) })
            } catch let error as DaikinNetworkError {
                guard attempt < Self.maxAttempts, error.isRetryable else { throw Self.describe(error, host: host) }
                let delay = min(Self.retryBaseDelay * (1 << (attempt - 1)), Self.retryMaxDelay)
                log("Request to \(host) failed (\(error.code)); retrying in \(Int(delay / .milliseconds(1)))ms (attempt \(attempt + 1)/\(Self.maxAttempts))")
                try await sleep(delay)
                attempt += 1
            }
        }
    }

    /// A socket error a user can act on: which host could not be reached, and where to look.
    static func describe(_ error: DaikinNetworkError, host: String) -> DaikinError {
        let reason = "\(error.message) (\(error.code))"
        guard error.isRetryable else { return DaikinError("Request to \(host) failed: \(reason)") }
        return DaikinError(
            "Request to \(host) failed after \(maxAttempts) attempts: \(reason). The Homeswift host could not get a response from https://\(host). "
                + "Verify it is reachable from this host (curl -v), and check for firewall/DNS filtering, broken IPv6 connectivity or a low-MTU link "
                + "— the Daikin endpoints themselves are usually fine.")
    }

    /// The token client of a Mobile App login.
    ///
    /// When the refresh token itself is refused (`invalid_grant`), it logs in again with the configured email and
    /// password: they are in the config, so there is nothing for the user to do. This runs inside the client's one
    /// refresh at a time, so polling, HomeKit writes and the WebSocket all recover and share one login. Once Gigya has
    /// refused the credentials or left the registration pending, it does not send them again until a refresh succeeds
    /// (after a sign-in through Setup, say): each attempt would count towards an account lockout.
    static func client(
        file: TokenLocation, credentials: (email: String, password: String)?, http: DaikinHTTP, log: @escaping @Sendable (String) -> Void,
        onError: @escaping @Sendable (String) -> Void, sleep: (@Sendable (Duration) async throws -> Void)? = nil
    ) -> TokenClient {
        var login = MobileOAuth(email: credentials?.email ?? "", password: credentials?.password ?? "", http: http, log: log)
        if let sleep { login.sleep = sleep }
        let canLogIn = credentials != nil
        // The last refusal of the configured credentials, shared by this client's refreshes.
        let rejected = NIOLockedValueBox<CredentialsRejected?>(nil)
        return TokenClient(file: file, onError: onError) { [login] refreshToken in
            do {
                let tokens = try await login.refresh(refreshToken)
                rejected.withLockedValue { $0 = nil }
                return tokens
            } catch let error as OAuthError where error.isInvalidGrant && canLogIn {
                if var again = rejected.withLockedValue({ $0 }) {
                    again.message = again.registration != nil
                        ? "Refresh token rejected, and the login was refused earlier: \(again.message)"
                        : "Refresh token rejected, and the configured credentials were rejected earlier (\(again.message)). "
                            + "Check the email and password, then sign in again on Add accessories in the Homeswift UI."
                    throw again
                }
                log("Refresh token rejected (invalid_grant), logging in again with the configured credentials...")
                do {
                    let tokens = try await login.authenticate()
                    rejected.withLockedValue { $0 = nil }
                    return tokens
                } catch let refused as CredentialsRejected {
                    rejected.withLockedValue { $0 = refused }
                    throw refused
                }
            }
        }
    }
}
