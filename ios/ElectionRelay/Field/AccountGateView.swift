import SwiftUI

/// Sign in is first. Register holds the party question. Forgot your password
/// sends a new phone code, and can also reset the website password.
struct AccountGateView: View {
    var deskURL: String
    var onSignInCode: (String) -> Void
    var onRegister: (String, String, Bool, Bool) -> Void

    @State private var gate = "sign-in"
    @State private var email = ""
    @State private var name = ""
    @State private var declareParty = false
    @State private var partyCode = ""
    @State private var partyAgent = false
    @State private var note = ""

    private let parties: [(String, String)] = [
        ("A", "Accord"), ("AA", "Action Alliance"), ("ADP", "Action Democratic Party"),
        ("APC", "All Progressives Congress"), ("APGA", "All Progressives Grand Alliance"),
        ("LP", "Labour Party"), ("NNPP", "New Nigeria Peoples Party"), ("PDP", "Peoples Democratic Party"),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("Account", selection: $gate) {
                Text("Sign in").tag("sign-in")
                Text("Register").tag("register")
            }
            .pickerStyle(.segmented)
            if gate == "forgot" {
                Text("Forgot your password?").font(.title2)
                Text("This phone signs in with a code, not a saved password. A new code goes to the email. If this address also has a website password, that reset starts too.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                TextField("Email", text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                Button("Send a new sign-in code") {
                    onSignInCode(email)
                    Task { await resetWebsitePassword() }
                }
                .disabled(!email.contains("@"))
            } else if gate == "sign-in" {
                Text("Sign in").font(.title2)
                Text("Use the email on the account. The party question is only on Register.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                TextField("Email", text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                Button("Sign in with a code") { onSignInCode(email) }
                    .disabled(!email.contains("@"))
                Button("Forgot your password?") { gate = "forgot" }
            } else {
                Text("Create an account").font(.title2)
                Text("REGISTRATION").font(.caption).foregroundStyle(.orange)
                Text("The name and party question are under this title.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                TextField("Name", text: $name)
                TextField("Email", text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                Text("Do you want to indicate your party affiliation?")
                Picker("Party affiliation", selection: $declareParty) {
                    Text("No").tag(false)
                    Text("Yes").tag(true)
                }
                if declareParty {
                    Picker("Party", selection: $partyCode) {
                        Text("Select a party").tag("")
                        ForEach(parties, id: \.0) { party in
                            Text("\(party.0) · \(party.1)").tag(party.0)
                        }
                    }
                    Text("Are you a party Agent on ground?")
                    Picker("Party agent", selection: $partyAgent) {
                        Text("No").tag(false)
                        Text("Yes").tag(true)
                    }
                }
                Button("Create account") {
                    onRegister(email, name, declareParty, declareParty && partyAgent)
                }
                .disabled(name.trimmingCharacters(in: .whitespaces).count < 2 || !email.contains("@") || (declareParty && partyCode.isEmpty))
            }
            if !note.isEmpty { Text(note).font(.footnote) }
        }
        .padding()
    }

    private func resetWebsitePassword() async {
        let base = deskURL.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: "\(base)/api/password-reset"), !base.isEmpty else {
            note = "Set the website address to reset a website password. The phone code still sends."
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["email": email.lowercased()])
        do {
            let (data, _) = try await URLSession.shared.data(for: request)
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            if json?["mailed"] as? Bool == true {
                note = "Check that email for the website reset link. The phone code is separate."
            } else {
                note = "If that email has a website password, the reset was started. Use the new phone code to get in here."
            }
        } catch {
            note = "The phone code can still be used. The website reset did not start."
        }
    }
}
