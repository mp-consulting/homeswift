import Crypto
import Foundation
import Homeswift
import HomeswiftNetwork
import HomeswiftPlugin
import NIOConcurrencyHelpers
import Testing

@testable import HomeswiftDaikinCloud

/// The Homebridge plugin's token-client, token-storage, Developer Portal and Mobile App login tests.
@Suite(.timeLimit(.minutes(1)))
struct OAuthTests {
    let directory = temporaryDirectory()
    let tokenURL = DeveloperPortalOAuth.tokenEndpoint

    // MARK: Token sets

    @Test func expiry() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        let tokens = TokenSet(access_token: "a", token_type: "Bearer", expires_in: 3600)
        #expect(tokens.withExpiresAt(now: now).expires_at == 1_003_600)
        #expect(tokens.expires_at == nil)
        var fixed = tokens
        fixed.expires_at = 42
        #expect(fixed.withExpiresAt(now: now).expires_at == 42)
        var expiring = tokens
        expiring.expires_at = 1_000_000 + TokenSet.expiryBuffer - 1
        #expect(expiring.isExpiring(now: now))
        expiring.expires_at = 1_000_000 + TokenSet.expiryBuffer + 1
        #expect(!expiring.isExpiring(now: now))
        #expect(TokenSet(access_token: "a", token_type: "Bearer").isExpiring(now: now))
    }

    @Test func tokenResponses() throws {
        let html = HTTPResponse.text("<html><body>Request blocked</body></html>", status: 403)
        #expect(throws: DaikinError("Token refresh failed: idp.onecta.daikineurope.com returned a non-JSON response (HTTP 403): an HTML page, Request blocked")) {
            try TokenResponse.parse(html, url: tokenURL, context: "Token refresh failed")
        }
        #expect(throws: DaikinError("Token refresh failed: idp.onecta.daikineurope.com returned a non-JSON response (HTTP 502) with an empty body")) {
            try TokenResponse.parse(.text("", status: 502), url: tokenURL, context: "Token refresh failed")
        }
        let valid = try TokenResponse.parse(.json(["access_token": "a", "refresh_token": "r", "token_type": "Bearer", "expires_in": 3600]), url: tokenURL, context: "x")
        #expect(valid == TokenSet(access_token: "a", refresh_token: "r", token_type: "Bearer", expires_in: 3600))
        #expect(throws: OAuthError(message: "x: invalid_grant - Refresh token expired (HTTP 400)", code: "invalid_grant")) {
            try TokenResponse.parse(.json(["error": "invalid_grant", "error_description": "Refresh token expired"], status: 400), url: tokenURL, context: "x")
        }
        #expect(throws: DaikinError("x: idp.onecta.daikineurope.com returned HTTP 500")) {
            try TokenResponse.parse(.json(["message": "boom"], status: 500), url: tokenURL, context: "x")
        }
        do {
            _ = try TokenResponse.parse(.json(["access_token": 42, "token_type": "Bearer", "secret": "hidden"]), url: tokenURL, context: "x")
            Issue.record("no error")
        } catch let error as DaikinError {
            #expect(error.message == "x: idp.onecta.daikineurope.com returned an invalid token response (missing or malformed: access_token)")
            #expect(!error.message.contains("42"))
        }
    }

    @Test func tokenSetIsSealedAndValidated() throws {
        let location = tokenLocation(directory, ".daikin-mobile-tokenset")
        let legacy = try #require(location.legacyFile)
        #expect(TokenFile.load(location) == nil)
        let tokens = TokenSet(access_token: "a-access", refresh_token: "r", token_type: "Bearer", expires_in: 3600, expires_at: 1_700_000_000)
        try TokenFile.save(tokens, to: location)
        #expect(TokenFile.load(location) == tokens)
        #expect(try !String(contentsOf: location.vault.url, encoding: .utf8).contains("a-access"))
        #expect(!FileManager.default.fileExists(atPath: legacy.path))
        TokenFile.delete(location)
        TokenFile.delete(location)
        #expect(TokenFile.load(location) == nil)

        // A file that is not a token set stays where it is, unread.
        try Data("not json".utf8).write(to: legacy)
        #expect(TokenFile.load(location) == nil)
        // A token file written by the Homebridge plugin moves into the vault.
        try Data(#"{"access_token":"a","refresh_token":"r","token_type":"Bearer","expires_in":3600,"expires_at":1767000000,"scope":"openid"}"#.utf8).write(to: legacy)
        #expect(TokenFile.load(location)?.expires_at == 1_767_000_000)
        #expect(!FileManager.default.fileExists(atPath: legacy.path))
        #expect(TokenFile.load(location)?.expires_at == 1_767_000_000)
    }

    @Test func tokenClientRefreshes() async throws {
        let url = tokenLocation(directory, "tokens")
        try TokenFile.save(TokenSet(access_token: "old", refresh_token: "refresh", token_type: "Bearer", expires_at: 1), to: url)
        let calls = NIOLockedValueBox(0)
        let release = Signal()
        let client = TokenClient(file: url) { refresh in
            #expect(refresh == "refresh")
            calls.withLockedValue { $0 += 1 }
            await release.wait()
            // No refresh_token: the server does not rotate it.
            return TokenSet(access_token: "fresh", token_type: "Bearer", expires_in: 3600)
        }
        #expect(await client.isAuthenticated())
        async let first = client.accessToken()
        async let second = client.accessToken()
        #expect(await eventually { calls.withLockedValue { $0 } == 1 })
        release.fire()
        #expect(try await [first, second] == ["fresh", "fresh"])
        #expect(calls.withLockedValue { $0 } == 1)
        #expect(TokenFile.load(url)?.refresh_token == "refresh")
        #expect(TokenFile.load(url)?.expires_at != nil)
        // A token outside the margin is used as it is.
        #expect(try await client.accessToken() == "fresh")
        #expect(calls.withLockedValue { $0 } == 1)
        await client.clear()
        #expect(!(await client.isAuthenticated()))
        await #expect(throws: DaikinError("Not authenticated. Please authenticate first.")) { try await client.accessToken() }
    }

    @Test func aFailedRefreshIsTriedAgain() async throws {
        let url = tokenLocation(directory, "tokens")
        try TokenFile.save(TokenSet(access_token: "old", refresh_token: "refresh", token_type: "Bearer", expires_at: 1), to: url)
        let attempts = NIOLockedValueBox(0)
        let client = TokenClient(file: url) { _ in
            let attempt = attempts.withLockedValue { value -> Int in
                value += 1
                return value
            }
            if attempt == 1 { throw DaikinError("Token refresh failed: invalid_grant") }
            return TokenSet(access_token: "fresh", refresh_token: "new", token_type: "Bearer", expires_in: 3600)
        }
        await #expect(throws: DaikinError("Token refresh failed: invalid_grant")) { try await client.accessToken() }
        #expect(try await client.accessToken() == "fresh")
        #expect(TokenFile.load(url)?.refresh_token == "new")
    }

    /// Revoking from the page while a poll refreshes: the refresh's answer must not write the login back.
    @Test func aRefreshInFlightDoesNotRestoreClearedTokens() async throws {
        let url = tokenLocation(directory, "tokens")
        try TokenFile.save(TokenSet(access_token: "old", refresh_token: "refresh", token_type: "Bearer", expires_at: 1), to: url)
        let started = Signal()
        let release = Signal()
        let client = TokenClient(file: url) { _ in
            started.fire()
            await release.wait()
            return TokenSet(access_token: "fresh", refresh_token: "new", token_type: "Bearer", expires_in: 3600)
        }
        let refresh = Task { try await client.accessToken() }
        await started.wait()
        await client.clear()
        release.fire()
        await #expect(throws: DaikinError("Not authenticated. Please authenticate first.")) { try await refresh.value }
        #expect(TokenFile.load(url) == nil)
        #expect(!(await client.isAuthenticated()))
    }

    @Test func expiredWithoutARefreshToken() async throws {
        let url = tokenLocation(directory, "tokens")
        try TokenFile.save(TokenSet(access_token: "old", token_type: "Bearer", expires_at: 1), to: url)
        let client = TokenClient(file: url) { _ in Issue.record("refreshed"); throw DaikinError("no") }
        await #expect(throws: DaikinError("Token expired and no refresh token available. Please re-authenticate.")) { try await client.accessToken() }
    }

    // MARK: Developer Portal

    @Test func developerPortalFlow() async throws {
        let url = DeveloperPortalOAuth.authorizationURL(clientID: "client id", redirectURI: "https://192.168.1.10:8582", state: "abc")
        #expect(url == "https://idp.onecta.daikineurope.com/v1/oidc/authorize?response_type=code&client_id=client+id&redirect_uri=https%3A%2F%2F192.168.1.10%3A8582&scope=openid+onecta%3Abasic.integration&state=abc")
        #expect(DeveloperPortalOAuth.makeState().count == 64)

        let http = FakeHTTP { request, _ in
            if request.url.path.hasSuffix("/revoke") { return .text("", status: 500) }
            switch request.form["grant_type"] {
            case "authorization_code": return .json(["access_token": "a", "refresh_token": "r", "token_type": "Bearer", "expires_in": 3600])
            case "refresh_token": return .json(["error": "invalid_grant"], status: 400)
            default: return .text("<html>", status: 500)
            }
        }
        let tokens = try await DeveloperPortalOAuth.exchangeCode("the-code", clientID: "id", clientSecret: "secret", redirectURI: "https://h:1", http: DaikinHTTP(transport: http))
        #expect(tokens.expires_at != nil)
        #expect(http.all[0].form == ["grant_type": "authorization_code", "code": "the-code", "redirect_uri": "https://h:1", "client_id": "id", "client_secret": "secret"])
        #expect(http.all[0].header("Content-Type") == "application/x-www-form-urlencoded")
        await #expect(throws: OAuthError(message: "Token refresh failed: invalid_grant (HTTP 400)", code: "invalid_grant")) {
            try await DeveloperPortalOAuth.refresh("r", clientID: "id", clientSecret: "secret", http: DaikinHTTP(transport: http))
        }
        await #expect(throws: DaikinError("Token revocation failed: HTTP 500")) {
            try await DeveloperPortalOAuth.revoke("r", clientID: "id", clientSecret: "secret", http: DaikinHTTP(transport: http))
        }
        #expect(http.all.last?.form["token_type_hint"] == "refresh_token")
    }

    // MARK: Mobile App

    /// The Gigya and OIDC endpoints, with what `login` answers: `afterRegistration` once `register` was called.
    /// Each OIDC authorize request gets a context of its own (`test-context-123`, then `-124`, ...).
    final class Gigya: @unchecked Sendable {
        let login: JSONValue
        let register: JSONValue
        let failures = NIOLockedValueBox(0)
        let http: FakeHTTP

        /// `refresh`: what the token endpoint answers a refresh grant, with HTTP 400 (an OAuth error body).
        init(
            login: JSONValue, register: JSONValue = ["errorCode": 0, "sessionInfo": ["login_token": "stale-login-token"]],
            afterRegistration: JSONValue = ["errorCode": 0, "sessionInfo": ["login_token": "fresh-login-token"]], failures: Int = 0, code: String = "ETIMEDOUT",
            refresh: JSONValue? = nil
        ) {
            self.login = login
            self.register = register
            self.failures.withLockedValue { $0 = failures }
            let remaining = self.failures
            let registered = NIOLockedValueBox(false)
            let contexts = NIOLockedValueBox(122)
            http = FakeHTTP { request, _ in
                if remaining.withLockedValue({ value -> Bool in
                    guard value > 0 else { return false }
                    value -= 1
                    return true
                }) {
                    throw DaikinNetworkError(code: code, message: "connect \(code)")
                }
                let url = request.url.absoluteString
                if url.contains("/authorize/continue") { return HTTPResponse(status: 302, headers: [("location", "daikinunified://login?code=auth-code-456")]) }
                if url.contains("/authorize?") {
                    let context = contexts.withLockedValue { value -> Int in value += 1; return value }
                    return HTTPResponse(status: 302, headers: [("location", "https://id.daikin.eu/cdc/onecta/oidc/proxy.html?context=test%2Dcontext-\(context)&mode=login")])
                }
                if url.contains("accounts.webSdkBootstrap") { return .json([:], headers: [("set-cookie", "gig_canary=abc123; Path=/"), ("set-cookie", "gig_canary_ver=1; Path=/")]) }
                if url.contains("accounts.login") { return .json(registered.withLockedValue { $0 } ? afterRegistration : login) }
                if url.contains("accounts.register") {
                    registered.withLockedValue { $0 = true }
                    return .json(register)
                }
                if let refresh, request.form["grant_type"] == "refresh_token" { return .json(refresh, status: 400) }
                if url.contains("/oidc/token") { return .json(["access_token": "access-token-final", "refresh_token": "refresh-token-final", "token_type": "Bearer", "expires_in": 3600]) }
                return .text("Unexpected", status: 500)
            }
        }
    }

    func mobile(_ gigya: Gigya, log: LogRecorder) -> MobileOAuth {
        var oauth = MobileOAuth(email: "john.doe@example.com", password: "test-password", http: DaikinHTTP(transport: gigya.http), log: { log.logger.info("\($0)") })
        oauth.sleep = { _ in }
        return oauth
    }

    @Test func mobileLogin() async throws {
        let gigya = Gigya(login: ["errorCode": 0, "sessionInfo": ["login_token": "lt"]])
        let log = LogRecorder()
        let tokens = try await mobile(gigya, log: log).authenticate()
        #expect(tokens.access_token == "access-token-final")
        let requests = gigya.http.all
        #expect(requests.count == 5)
        #expect(requests.allSatisfy { $0.header("User-Agent") == "okhttp/4.12.0" })
        let authorize = try #require(requests.first)
        #expect(URLQuery.parameter("code_challenge_method", in: authorize.url.absoluteString) == "S256")
        #expect(URLQuery.parameter("scope", in: authorize.url.absoluteString) == "openid onecta:onecta.application offline_access")
        // The context from the redirect, decoded, and the cookies of the bootstrap.
        #expect(URLQuery.parameter("pageURL", in: requests[1].url.absoluteString)?.contains("context=test-context-123") == true)
        let login = requests[2]
        #expect(login.form["loginID"] == "john.doe@example.com")
        #expect(login.form["password"] == "test-password")
        #expect(login.header("Cookie") == "gig_canary=abc123; gig_canary_ver=1; gig_bootstrap_3_xRB3jaQ62bVjqXU1omaEsPDVYC0Twi1zfq1zHPu_5HFT0zWkDvZJS97Yw1loJnTm=cdc_ver4")
        #expect(try JSONValue(string: login.form["riskContext"] ?? "")["b0"] == 14063)
        #expect(requests[3].header("Cookie")?.hasSuffix("glt_3_xRB3jaQ62bVjqXU1omaEsPDVYC0Twi1zfq1zHPu_5HFT0zWkDvZJS97Yw1loJnTm=lt") == true)
        let exchange = requests[4]
        #expect(exchange.header("Authorization") == "Basic " + Data("FjS6T5oZHvzpZENIDybFRdtK:_yWGLBGUnQFrN-u7uIOAZhSBsJOfcnBs0IS87wTgUvUmnLnEOs4NQmaKagqZBpQpG0XYl07KeCx8XHHKxAn24w".utf8).base64EncodedString())
        #expect(exchange.form["code"] == "auth-code-456")
        #expect(exchange.form["redirect_uri"] == "daikinunified://cdc/")
        // The verifier matches the challenge.
        let verifier = try #require(exchange.form["code_verifier"])
        #expect(Secrets.base64URL(Data(SHA256Digest(verifier))) == URLQuery.parameter("code_challenge", in: authorize.url.absoluteString))
    }

    @Test func completesAPendingRegistration() async throws {
        let gigya = Gigya(login: [
            "errorCode": 206001, "errorMessage": "Account Pending Registration", "regToken": "reg-token-abc",
            "data": ["profile": ["countryResidence": "FR", "communicationLanguage": "fr"]], "profile": ["firstName": "Jean", "lastName": "Dupont"],
        ])
        let log = LogRecorder()
        #expect(try await mobile(gigya, log: log).authenticate().access_token == "access-token-final")
        #expect(log.contains("Account has pending registration (206001)"))
        #expect(log.contains("Pending registration completed successfully"))
        #expect(log.contains("Pending registration completed; restarting authentication with a fresh OAuth transaction..."))
        #expect(!log.contains("Using derived name"))
        // The login starts over: a second OIDC context, cookies, login and PKCE pair, and the token the registration
        // answered (the stale transaction's) is not the one sent on.
        let urls = gigya.http.all.map(\.url.absoluteString)
        #expect(urls.map { url in ["/authorize?", "webSdkBootstrap", "accounts.login", "accounts.register", "/authorize/continue", "/oidc/token"].first { url.contains($0) } ?? url } == [
            "/authorize?", "webSdkBootstrap", "accounts.login", "accounts.register", "/authorize?", "webSdkBootstrap", "accounts.login", "/authorize/continue", "/oidc/token",
        ])
        #expect(URLQuery.parameter("context", in: urls[7]) == "test-context-124")
        #expect(URLQuery.parameter("login_token", in: urls[7]) == "fresh-login-token")
        #expect(gigya.http.all[7].header("Cookie")?.hasSuffix("=fresh-login-token") == true)
        let verifier = try #require(gigya.http.all[8].form["code_verifier"])
        #expect(Secrets.base64URL(Data(SHA256Digest(verifier))) == URLQuery.parameter("code_challenge", in: urls[4]))
        #expect(URLQuery.parameter("code_challenge", in: urls[4]) != URLQuery.parameter("code_challenge", in: urls[0]))
        let register = try #require(gigya.http.all.first { $0.url.absoluteString.contains("accounts.register") })
        #expect(register.form["regToken"] == "reg-token-abc")
        #expect(try JSONValue(string: register.form["profile"] ?? "") == ["firstName": "Jean", "lastName": "Dupont"])
        #expect(try JSONValue(string: register.form["data"] ?? "") == ["profile": ["countryResidence": "FR", "communicationLanguage": "fr"]])
        #expect(register.form["finalizeRegistration"] == "true")
    }

    @Test func derivesANameFromTheEmail() async throws {
        let gigya = Gigya(login: ["errorCode": 206001, "regToken": "reg", "data": ["profile": [:]]])
        let log = LogRecorder()
        _ = try await mobile(gigya, log: log).authenticate()
        #expect(log.contains("Using derived name for registration: John Doe."))
        #expect(log.contains("countryResidence=US, communicationLanguage=en"))
    }

    /// The registration only has to succeed: its answer needs no login token.
    @Test func aRegistrationAnswersNoLoginToken() async throws {
        let gigya = Gigya(login: ["errorCode": 206001, "regToken": "reg", "data": ["profile": [:]]], register: ["errorCode": 0])
        #expect(try await mobile(gigya, log: LogRecorder()).authenticate().access_token == "access-token-final")
        #expect(logins(gigya) == 2)
        // A login that succeeds without a token is an error of its own, never a missing token sent on.
        let tokenless = Gigya(login: ["errorCode": 0, "sessionInfo": ["expires_in": 3600]])
        await #expect(throws: DaikinError("No login_token in Login failed response")) { try await mobile(tokenless, log: LogRecorder()).authenticate() }
        #expect(!tokenless.http.all.contains { $0.url.absoluteString.contains("/authorize/continue") })
    }

    static let pending = CredentialsRejected(
        message: "Login failed (206001): Daikin reports that the registration of this account is still pending and Homeswift could not complete it. "
            + "Finish the registration in the Daikin Onecta app (sign in and accept the terms), then restart Homeswift.",
        gigyaErrorCode: 206001,
        registration: "Login failed (206001): Daikin reports that the registration of this account is still pending and Homeswift could not complete it")

    /// A registration Daikin keeps pending is a refusal: the same login cannot succeed, so nothing sends it again.
    @Test func aRegistrationStillPendingIsARefusal() async throws {
        let stillPending: JSONValue = ["errorCode": 206001, "errorMessage": "Account Pending Registration", "regToken": "reg", "data": ["profile": [:]]]
        let gigya = Gigya(login: stillPending, afterRegistration: stillPending)
        await #expect(throws: Self.pending) { try await mobile(gigya, log: LogRecorder()).authenticate() }
        // One registration, not one for each login.
        #expect(gigya.http.all.filter { $0.url.absoluteString.contains("accounts.register") }.count == 1)
        #expect(logins(gigya) == 2)
        // Neither a login token nor a regToken: nothing to complete.
        let bare = Gigya(login: ["errorCode": 206001, "errorMessage": "Account Pending Registration"])
        await #expect(throws: Self.pending) { try await mobile(bare, log: LogRecorder()).authenticate() }
        #expect(!bare.http.all.contains { $0.url.absoluteString.contains("accounts.register") })
        #expect(Self.pending.setupMessage.hasSuffix("could not complete it. Finish the registration in the Daikin Onecta app (sign in and accept the terms), then try again."))
    }

    @Test func aPendingRegistrationIsNotSentAgain() async throws {
        let gigya = Gigya(login: ["errorCode": 206001, "errorMessage": "Account Pending Registration"], refresh: ["error": "invalid_grant"])
        let client = MobileOAuth.client(
            file: try expiredMobileTokens(), credentials: ("john.doe@example.com", "test-password"), http: DaikinHTTP(transport: gigya.http),
            log: { _ in }, onError: { _ in }, sleep: { _ in })
        await #expect(throws: Self.pending) { try await client.accessToken() }
        var again = Self.pending
        again.message = "Refresh token rejected, and the login was refused earlier: \(Self.pending.message)"
        await #expect(throws: again) { try await client.accessToken() }
        #expect(logins(gigya) == 1)
    }

    /// A registration Gigya refuses (4xxxxx) will be refused again: it stops the retries as a refused login does.
    @Test func aRefusedRegistrationIsNotSentAgain() async throws {
        let refusal = CredentialsRejected(
            message: "Registration completion failed (400006): Unallowed value. Finish the registration in the Daikin Onecta app (sign in and accept the terms), then restart Homeswift.",
            gigyaErrorCode: 400006, registration: "Registration completion failed (400006): Unallowed value")
        let pendingLogin: JSONValue = ["errorCode": 206001, "regToken": "reg", "data": ["profile": [:]]]
        let gigya = Gigya(login: pendingLogin, register: ["errorCode": 400006, "errorMessage": "Unallowed value"], afterRegistration: pendingLogin, refresh: ["error": "invalid_grant"])
        let client = MobileOAuth.client(
            file: try expiredMobileTokens(), credentials: ("john.doe@example.com", "test-password"), http: DaikinHTTP(transport: gigya.http),
            log: { _ in }, onError: { _ in }, sleep: { _ in })
        await #expect(throws: refusal) { try await client.accessToken() }
        await #expect(throws: CredentialsRejected.self) { try await client.accessToken() }
        // The second refresh sent nothing.
        #expect(logins(gigya) == 1)
        // A registration that itself answers "still pending" is the same refusal, not an error tried again for ever.
        let unfinished = Gigya(login: pendingLogin, register: ["errorCode": 206001, "errorMessage": "Account Pending Registration"])
        await #expect(throws: Self.pending) { try await mobile(unfinished, log: LogRecorder()).authenticate() }
        #expect(logins(unfinished) == 1)
        // A server error of the registration may pass: it stays an error that is tried again.
        let busy = Gigya(login: ["errorCode": 206001, "regToken": "reg", "data": ["profile": [:]]], register: ["errorCode": 500001, "errorMessage": "General Server Error"])
        await #expect(throws: DaikinError("Registration completion failed (500001): General Server Error")) { try await mobile(busy, log: LogRecorder()).authenticate() }
    }

    @Test func usesTheLoginTokenOfAPendingRegistration() async throws {
        let gigya = Gigya(login: ["errorCode": 206001, "errorMessage": "Account Pending Registration", "sessionInfo": ["login_token": "already-has-token"], "regToken": "unused"])
        let log = LogRecorder()
        #expect(try await mobile(gigya, log: log).authenticate().access_token == "access-token-final")
        #expect(!log.contains("Completing pending registration"))
        #expect(gigya.http.count == 5)
    }

    @Test func loginErrors() async throws {
        let wrong = Gigya(login: ["errorCode": 403042, "errorMessage": "Invalid LoginID"])
        await #expect(throws: CredentialsRejected(message: "Login failed (403042): Invalid LoginID", gigyaErrorCode: 403042)) {
            try await mobile(wrong, log: LogRecorder()).authenticate()
        }
        // A Gigya server error is not a refusal of the credentials: it may pass.
        let busy = Gigya(login: ["errorCode": 500001, "errorMessage": "General Server Error"])
        await #expect(throws: DaikinError("Login failed (500001): General Server Error")) { try await mobile(busy, log: LogRecorder()).authenticate() }
    }

    /// An answer the login cannot read names what is missing or malformed, never a value, with Gigya's own error.
    @Test func unexpectedGigyaAnswersNameTheirFields() async throws {
        let odd = Gigya(login: ["unexpected": true])
        await #expect(throws: DaikinError("Login failed: cdc.daikin.eu returned an unexpected response (HTTP 200, missing or malformed: errorCode)")) {
            try await mobile(odd, log: LogRecorder()).authenticate()
        }
        let list = Gigya(login: [1, 2])
        await #expect(throws: DaikinError("Login failed: cdc.daikin.eu returned an unexpected response (HTTP 200, missing or malformed: (body))")) {
            try await mobile(list, log: LogRecorder()).authenticate()
        }
        let text = Gigya(login: ["errorCode": "403042", "errorMessage": "Invalid LoginID", "regToken": 12])
        await #expect(throws: DaikinError("Login failed: cdc.daikin.eu returned an unexpected response (HTTP 200, missing or malformed: errorCode, regToken)")) {
            try await mobile(text, log: LogRecorder()).authenticate()
        }
        let malformed = Gigya(login: [
            "errorCode": 400006, "errorMessage": "Invalid  parameter\nvalue", "errorDetails": ["secret-detail"], "sessionInfo": ["login_token": ["secret-token"]],
        ])
        // Still a refusal of the request (4xxxxx): one that is not sent again, as before it named its fields.
        await #expect(throws: CredentialsRejected(
            message: "Login failed: cdc.daikin.eu returned an unexpected response (HTTP 200, missing or malformed: errorDetails, sessionInfo.login_token; "
                + "Gigya error 400006: Invalid parameter value)", gigyaErrorCode: 400006)) {
            try await mobile(malformed, log: LogRecorder()).authenticate()
        }
        let scalar = Gigya(login: ["errorCode": 0, "sessionInfo": "secret-session"])
        await #expect(throws: DaikinError("Login failed: cdc.daikin.eu returned an unexpected response (HTTP 200, missing or malformed: sessionInfo; Gigya error 0)")) {
            try await mobile(scalar, log: LogRecorder()).authenticate()
        }
    }

    /// A `null` is an absent field: an answer the login read before is not one it refuses now.
    @Test func aNullFieldIsAnAbsentOne() async throws {
        let null = JSONValue.null
        let gigya = Gigya(login: ["errorCode": 0, "errorMessage": null, "errorDetails": null, "regToken": null, "sessionInfo": ["login_token": "login-token-xyz"]])
        #expect(try await mobile(gigya, log: LogRecorder()).authenticate().access_token == "access-token-final")
        let pending = Gigya(login: ["errorCode": 206001, "regToken": "reg", "sessionInfo": null, "data": ["profile": [:]]], register: ["errorCode": 0, "sessionInfo": ["login_token": null]])
        #expect(try await mobile(pending, log: LogRecorder()).authenticate().access_token == "access-token-final")
        #expect(logins(pending) == 2)
    }

    /// Gigya's code from JSON never traps, and only an exact 0 is a success.
    @Test func gigyaErrorCodes() {
        #expect(MobileOAuth.errorCode(0) == 0)
        #expect(MobileOAuth.errorCode(403042) == 403042)
        #expect(MobileOAuth.errorCode(1e300) == Int.max)
        #expect(MobileOAuth.errorCode(-1e300) == Int.min)
        #expect(MobileOAuth.errorCode(0.5) != 0)
        #expect(MobileOAuth.errorCode(.infinity) == Int.max)
    }

    @Test func aHugeErrorCodeIsAnError() async throws {
        let odd = Gigya(login: ["errorCode": 1e300, "errorMessage": "Odd"])
        await #expect(throws: DaikinError("Login failed (\(Int.max)): Odd")) { try await mobile(odd, log: LogRecorder()).authenticate() }
    }

    @Test func retriesTransientNetworkFailures() async throws {
        let down = Gigya(login: [:], failures: 99)
        let log = LogRecorder()
        do {
            _ = try await mobile(down, log: log).authenticate()
            Issue.record("no error")
        } catch let error as DaikinError {
            #expect(error.message.contains("cdc.daikin.eu failed after 3 attempts"))
        }
        #expect(down.http.count == 3)
        #expect(log.contains("retrying in 1000ms (attempt 2/3)"))
        #expect(log.contains("retrying in 2000ms (attempt 3/3)"))

        let flaky = Gigya(login: ["errorCode": 0, "sessionInfo": ["login_token": "lt"]], failures: 1, code: "ECONNRESET")
        #expect(try await mobile(flaky, log: LogRecorder()).authenticate().access_token == "access-token-final")
        #expect(flaky.http.count == 6)

        let refused = Gigya(login: [:], failures: 99, code: "EPROTO")
        await #expect(throws: DaikinError("Request to cdc.daikin.eu failed: connect EPROTO (EPROTO)")) { try await mobile(refused, log: LogRecorder()).authenticate() }
        #expect(refused.http.count == 1)
    }

    // MARK: Logging in again

    func expiredMobileTokens() throws -> TokenLocation {
        let location = tokenLocation(directory, ".daikin-mobile-tokenset")
        try TokenFile.save(TokenSet(access_token: "old", refresh_token: "dead", token_type: "Bearer", expires_at: 1), to: location)
        return location
    }

    func logins(_ gigya: Gigya) -> Int { gigya.http.all.filter { $0.url.absoluteString.contains("accounts.login") }.count }

    @Test func aRefusedRefreshTokenLogsInAgain() async throws {
        let gigya = Gigya(login: ["errorCode": 0, "sessionInfo": ["login_token": "lt"]], refresh: ["error": "invalid_grant", "error_description": "expired"])
        let log = LogRecorder()
        let client = MobileOAuth.client(
            file: try expiredMobileTokens(), credentials: ("john.doe@example.com", "test-password"), http: DaikinHTTP(transport: gigya.http),
            log: { log.logger.info("\($0)") }, onError: { _ in }, sleep: { _ in })
        // Concurrent callers share the refresh, and so the login.
        async let first = client.accessToken()
        async let second = client.accessToken()
        #expect(try await [first, second] == ["access-token-final", "access-token-final"])
        #expect(logins(gigya) == 1)
        #expect(log.contains("Refresh token rejected (invalid_grant), logging in again with the configured credentials..."))
        #expect(TokenFile.load(tokenLocation(directory, ".daikin-mobile-tokenset"))?.refresh_token == "refresh-token-final")
    }

    @Test func refusedCredentialsAreNotSentAgain() async throws {
        let gigya = Gigya(login: ["errorCode": 403042, "errorMessage": "Invalid LoginID"], refresh: ["error": "invalid_grant"])
        let client = MobileOAuth.client(
            file: try expiredMobileTokens(), credentials: ("john.doe@example.com", "wrong"), http: DaikinHTTP(transport: gigya.http),
            log: { _ in }, onError: { _ in }, sleep: { _ in })
        await #expect(throws: CredentialsRejected(message: "Login failed (403042): Invalid LoginID", gigyaErrorCode: 403042)) { try await client.accessToken() }
        do {
            _ = try await client.accessToken()
            Issue.record("no error")
        } catch let error as CredentialsRejected {
            #expect(error.message.contains("rejected earlier (Login failed (403042): Invalid LoginID)"))
        }
        #expect(logins(gigya) == 1)
    }

    @Test func otherRefreshFailuresDoNotLogIn() async throws {
        // A server error is not a refused refresh token.
        let gigya = Gigya(login: ["errorCode": 0, "sessionInfo": ["login_token": "lt"]], refresh: ["error": "server_error"])
        let client = MobileOAuth.client(
            file: try expiredMobileTokens(), credentials: ("john.doe@example.com", "test-password"), http: DaikinHTTP(transport: gigya.http),
            log: { _ in }, onError: { _ in }, sleep: { _ in })
        await #expect(throws: OAuthError(message: "Token refresh failed: server_error (HTTP 400)", code: "server_error")) { try await client.accessToken() }
        // Without credentials there is nothing to log in with: the refusal comes back as it is.
        let refused = Gigya(login: [:], refresh: ["error": "invalid_grant"])
        let anonymous = MobileOAuth.client(
            file: try expiredMobileTokens(), credentials: nil, http: DaikinHTTP(transport: refused.http), log: { _ in }, onError: { _ in }, sleep: { _ in })
        await #expect(throws: OAuthError(message: "Token refresh failed: invalid_grant (HTTP 400)", code: "invalid_grant")) { try await anonymous.accessToken() }
        #expect(logins(gigya) == 0)
        #expect(logins(refused) == 0)
    }

    @Test func mobileRefresh() async throws {
        let http = FakeHTTP { request, index in
            #expect(request.form == ["grant_type": "refresh_token", "refresh_token": "rt"])
            #expect(request.header("Authorization")?.hasPrefix("Basic ") == true)
            return index == 1 ? .text("<html>WAF</html>", status: 403) : .json(["access_token": "a", "token_type": "Bearer", "expires_in": 3600])
        }
        let oauth = MobileOAuth(email: "", password: "", http: DaikinHTTP(transport: http))
        await #expect(throws: DaikinError("Token refresh failed: idp.onecta.daikineurope.com returned a non-JSON response (HTTP 403): an HTML page, WAF")) { try await oauth.refresh("rt") }
        #expect(try await oauth.refresh("rt").access_token == "a")
    }
}

/// SHA-256 of a string.
private func SHA256Digest(_ string: String) -> [UInt8] { Array(SHA256.hash(data: Data(string.utf8))) }

/// A token set's entry in the vault of `directory`, with the Homebridge plugin's file of `name` beside it.
func tokenLocation(_ directory: URL, _ name: String) -> TokenLocation {
    SecretFile(
        vault: CredentialVault(storage: directory), entryName: TokenLocation.entryName(instance: "daikincloud-test", file: name),
        owner: "DaikinCloud/test", legacyFile: directory.appendingPathComponent(name)
    )
}
