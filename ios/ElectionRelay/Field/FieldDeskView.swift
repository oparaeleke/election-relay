import SwiftUI

/// Account, wallet, party, bank, Send somebody, and Grab a job.
/// Election days, Members, and Dashboard stay on the staff website.
struct FieldDeskView: View {
    var client: DeskClient
    var wardId: String
    var pollingUnitId: String
    var email: String

    @State private var displayName = ""
    @State private var declareParty = false
    @State private var partyCode = ""
    @State private var partyAgent = false
    @State private var areaKind = "city"
    @State private var wallet = ""
    @State private var naira = "1000"
    @State private var membershipPlan = "basic"
    @State private var discountCode = ""
    @State private var resellerCode = ""
    @State private var buyerShare = "25"
    @State private var codeStats: [String] = []
    @State private var memberPlan = ""
    @State private var secondZone = "south-west"
    @State private var bankCode = ""
    @State private var accountNumber = ""
    @State private var mode = "bond"
    @State private var lockNaira = "2000"
    @State private var starts = ""
    @State private var ends = ""
    @State private var jobs: [[String: Any]] = []
    @State private var note = ""
    @State private var groupName = ""
    @State private var groupSecret = ""
    @State private var broadcastBody = ""
    @State private var boardGroup = 0
    @State private var notes: [[String: Any]] = []
    @State private var shareVideoId = ""
    @State private var shareURL = ""
    @State private var holdDays = 365
    @State private var receiveUnit = ""
    @State private var receiveFrom = ""
    @State private var receiveTo = ""
    @State private var receiveQuality = ""
    @State private var receiveCamera = ""
    @State private var receiveRows: [[String: Any]] = []
    @State private var holdQuote = ""
    @State private var audience = 0
    @State private var who = "public"
    @State private var groupQuery = ""
    @State private var groupHits: [(Int, String)] = []
    @State private var pickedGroup = 0
    @State private var pickedName = ""
    @State private var groups: [(Int, String)] = []

    var body: some View {
        Form {
            Section("Receive") {
                Text("Search recordings at one polling unit. This location fills the unit from where you are. From and To are optional, like 2026-02-16T08:00.")
                TextField("Polling unit", text: $receiveUnit)
                Button("This location") { Task { await locateReceive() } }
                TextField("From", text: $receiveFrom)
                TextField("To", text: $receiveTo)
                Picker("Quality", selection: $receiveQuality) {
                    Text("Any").tag("")
                    Text("480p").tag("480")
                    Text("540p").tag("540")
                    Text("720p").tag("720")
                    Text("1080p").tag("1080")
                }
                Picker("Camera", selection: $receiveCamera) {
                    Text("Every camera").tag("")
                    Text("Rear").tag("rear")
                    Text("Front").tag("front")
                    Text("Body").tag("body")
                    Text("Drone").tag("drone")
                }
                Button("Search") { Task { await searchReceive() } }
                ForEach(receiveRows.indices, id: \.self) { index in
                    let row = receiveRows[index]
                    VStack(alignment: .leading) {
                        Text("\(row["display_name"] as? String ?? "Camera") · \(row["camera_id"] as? String ?? "") · \(row["quality"] as? String ?? "")p")
                        Text("\(row["started_at"] as? String ?? "") · held until \(row["retain_until"] as? String ?? "")")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        Button("Share this result") {
                            Task {
                                let id = (row["id"] as? NSNumber)?.intValue ?? 0
                                do {
                                    let parsed = try await client.call(action: "share-video", data: ["videoId": id, "origin": client.deskURL]) as? [String: Any]
                                    receiveRows[index]["shareUrl"] = parsed?["url"] as? String ?? ""
                                    note = receiveRows[index]["shareUrl"] as? String ?? ""
                                } catch {
                                    note = error.localizedDescription
                                }
                            }
                        }
                        if let url = URL(string: row["shareUrl"] as? String ?? "") {
                            ShareLink(item: url, subject: Text("Election video"), message: Text("Download Election Relay to watch."))
                        }
                    }
                }
            }
            Section("Account") {
                Text("This account both films and watches. There is no role to pick.")
                TextField("Name", text: $displayName)
                Text(email).foregroundStyle(.secondary)
                Text("Ward \(wardId)")
                Text("Polling unit \(pollingUnitId)")
                Picker("Where the unit sits", selection: $areaKind) {
                    Text("Big city").tag("city")
                    Text("Remote").tag("remote")
                }
                Toggle("Do you want to indicate your party affiliation?", isOn: $declareParty)
                if declareParty {
                    Picker("Party", selection: $partyCode) {
                        Text("Select a party").tag("")
                        ForEach(inecParties, id: \.0) { party in
                            Text("\(party.0) · \(party.1)").tag(party.0)
                        }
                    }
                    Text("Are you a party Agent on ground?")
                    Picker("Party agent", selection: $partyAgent) {
                        Text("Yes").tag(true)
                        Text("No").tag(false)
                    }
                    .pickerStyle(.segmented)
                }
                Button("Save account") { Task { await saveProfile() } }
            }
            Section("Wallet") {
                Text(wallet.isEmpty ? "Wallet not loaded" : wallet)
                Text("Onboarding is a 2-year membership. Paying again replaces the level and adds two years.")
                Picker("Membership", selection: $membershipPlan) {
                    Text("Basic Activation · ₦3,000 · your LGA").tag("basic")
                    Text("Next Level · ₦10,000 · your state").tag("state")
                    Text("Elevated Unicorn · ₦25,000 · your geo-zone").tag("zone")
                    Text("People's Favorite · ₦50,000 · two geo-zones").tag("zones")
                    Text("Tier 1 · ₦100,000 · whole country · 25% code").tag("country")
                    Text("Tier 1 Citizens Extra · ₦500,000 · priority support · 25% code").tag("extra")
                    Text("Presidential, PAs and Levels · ₦1,000,000 · highest priority support · 25% code").tag("presidential")
                }
                TextField("Discount code, optional", text: $discountCode)
                    .textInputAutocapitalization(.characters)
                if membershipPlan == "zones" {
                    Text("Your registered zone is included. Pick the second zone.")
                    Picker("Second geo-zone", selection: $secondZone) {
                        Text("North West").tag("north-west")
                        Text("North East").tag("north-east")
                        Text("North Central").tag("north-central")
                        Text("South West").tag("south-west")
                        Text("South East").tag("south-east")
                        Text("South South").tag("south-south")
                    }
                }
                TextField("Naira", text: $naira).keyboardType(.numberPad)
                Button("Pay this 2-year membership") { Task { await pay(purpose: "onboard") } }
                if memberPlan == "country" || memberPlan == "extra" || memberPlan == "presidential" {
                    Text("The platform sets aside 25%. The number is how much of that the buyer keeps. The rest is credited to your wallet.")
                    TextField("Buyer keeps, 0 to 25", text: $buyerShare).keyboardType(.numberPad)
                    TextField("New reseller code", text: $resellerCode)
                        .textInputAutocapitalization(.characters)
                    Button("Issue code") { Task { await issueCode() } }
                    if codeStats.isEmpty {
                        Text("No one has subscribed with your codes yet.")
                    } else {
                        ForEach(codeStats, id: \.self) { line in
                            Text(line)
                        }
                    }
                }
                Button("Top up wallet") { Task { await pay(purpose: "wallet") } }
                Button("Refresh") { Task { await loadHome() } }
            }
            Section("Bank") {
                TextField("Paystack bank code", text: $bankCode)
                TextField("10-digit account", text: $accountNumber).keyboardType(.numberPad)
                Button("Check the account") { Task { await resolve() } }
                Button("Cash out") { Task { await cashOut() } }
            }
            Section("User groups") {
                Text("Create takes ₦3,000 from the wallet. Join takes ₦500 if the secret word matches.")
                TextField("Group name", text: $groupName)
                SecureField("Secret word", text: $groupSecret)
                Button("Create for ₦3,000") {
                    Task {
                        do {
                            let check = try await client.call(action: "group-name", data: ["name": groupName]) as? [String: Any]
                            if check?["taken"] as? Bool == true {
                                note = "That name is already in use. Change the name."
                                return
                            }
                        } catch {
                            note = error.localizedDescription
                            return
                        }
                        await run("create-group", ["name": groupName, "secret": groupSecret])
                    }
                }
                Button("Join for ₦500") { Task { await run("join-group", ["name": groupName, "secret": groupSecret]) } }
                Text("Text board. Pick a group. Any member can post text only, for ₦5. No video.")
                Picker("Group", selection: $boardGroup) {
                    Text("Select a group").tag(0)
                    ForEach(groups, id: \.0) { group in
                        Text(group.1).tag(group.0)
                    }
                }
                TextField("Text only", text: $broadcastBody)
                Button("Creator text for ₦50") {
                    Task { await run("group-text", ["groupId": boardGroup, "body": broadcastBody]) }
                }
                Button("Post on the text board for ₦5") {
                    Task {
                        await run("group-note", ["groupId": boardGroup, "body": broadcastBody])
                        await loadBoard()
                    }
                }
                Button("Show the text board") { Task { await loadBoard() } }
                ForEach(notes.indices, id: \.self) { index in
                    let row = notes[index]
                    VStack(alignment: .leading) {
                        Text("\(row["name"] as? String ?? "") · \(row["display_name"] as? String ?? "")")
                        Text(row["body"] as? String ?? "")
                    }
                }
                Text("Share a recording. The link asks people to download the app. It does not play the video.")
                TextField("Video id", text: $shareVideoId).keyboardType(.numberPad)
                Button("Share video") {
                    Task {
                        do {
                            let parsed = try await client.call(action: "share-video", data: ["videoId": Int(shareVideoId) ?? 0, "origin": client.deskURL]) as? [String: Any]
                            shareURL = parsed?["url"] as? String ?? ""
                            note = shareURL
                        } catch {
                            note = error.localizedDescription
                        }
                    }
                }
                if let url = URL(string: shareURL), !shareURL.isEmpty {
                    ShareLink(item: url, subject: Text("Election video"), message: Text("Download Election Relay to watch."))
                }
                Text("Extend the lock. Only the uploader, or someone who has watched this video, can pay. The price is the keep-longer multiplier times the upload. Staff set that multiplier on the website. The default is 3.")
                Picker("Hold from the recording", selection: $holdDays) {
                    Text("90 days").tag(90)
                    Text("180 days").tag(180)
                    Text("1 year").tag(365)
                }
                Button("Show the hold price") {
                    Task {
                        do {
                            let parsed = try await client.call(action: "quote-hold", data: ["videoId": Int(shareVideoId) ?? 0, "days": holdDays]) as? [String: Any]
                            let role = (parsed?["role"] as? String) == "uploader" ? "Uploader" : "Viewer"
                            let until = parsed?["retainUntil"] as? String ?? ""
                            let amount = (parsed?["amountKobo"] as? NSNumber)?.intValue ?? 0
                            let times = (parsed?["multiplier"] as? NSNumber)?.intValue ?? 3
                            let basis = (parsed?["basisKobo"] as? NSNumber)?.intValue ?? 0
                            holdQuote = "\(role) hold until \(until) costs ₦\(amount / 100). That is \(times)× the upload of ₦\(basis / 100)."
                            note = holdQuote
                        } catch {
                            note = error.localizedDescription
                        }
                    }
                }
                if !holdQuote.isEmpty { Text(holdQuote) }
                Button("Pay and extend the lock") {
                    Task {
                        do {
                            let parsed = try await client.call(action: "extend-hold", data: ["videoId": Int(shareVideoId) ?? 0, "days": holdDays]) as? [String: Any]
                            let until = parsed?["retainUntil"] as? String ?? ""
                            let amount = (parsed?["amountKobo"] as? NSNumber)?.intValue ?? 0
                            note = "Held until \(until). ₦\(amount / 100) left the wallet."
                            holdQuote = note
                        } catch {
                            note = error.localizedDescription
                        }
                    }
                }
                .disabled(holdQuote.isEmpty)
            }
            Section("Send somebody") {
                Text("Bond Contract locks a deposit to one person. Free Upload Credit spends a shared wallet. Ginger your Swagger is shared by whoever uploaded, and comes back if nobody did.")
                Picker("Sponsorship", selection: $mode) {
                    Text("Bond Contract").tag("bond")
                    Text("Free Upload Credit").tag("credit")
                    Text("Ginger your Swagger").tag("ginger")
                }
                if mode == "bond" {
                    TextField("Deposit the recorder must lock, in naira", text: $lockNaira).keyboardType(.numberPad)
                }
                TextField("Starts, 2026-02-16T08:00", text: $starts)
                TextField("Ends, 2026-02-16T16:00", text: $ends)
                Picker("Who can take this", selection: $who) {
                    Text("Public").tag("public")
                    Text("User Group").tag("group")
                }
                if who == "group" {
                    TextField("Type a user group", text: $groupQuery)
                        .onChange(of: groupQuery) { value in
                            guard value != pickedName else { return }
                            pickedGroup = 0
                            Task { await suggestGroups(value) }
                        }
                    ForEach(groupHits, id: \.0) { hit in
                        Button(hit.1) {
                            pickedGroup = hit.0
                            pickedName = hit.1
                            groupHits = []
                            groupQuery = hit.1
                        }
                    }
                    Text(pickedGroup > 0 ? "Selected. Only members of this group can take it." : "The six closest names stay here until you select one.")
                }
                Button("Pay and post") { Task { await sponsor() } }
            }
            Section("Grab a job") {
                Button("Load jobs in my ward") { Task { await loadJobs() } }
                ForEach(jobs.indices, id: \.self) { index in
                    let row = jobs[index]
                    let id = row["id"] as? Int ?? 0
                    let kind = row["mode"] as? String ?? ""
                    let reserved = row["group_name"] as? String ?? ""
                    VStack(alignment: .leading) {
                        Text("#\(id) \(row["polling_unit_id"] as? String ?? "") \(kind) \(reserved.isEmpty ? "Public" : "Reserved for \(reserved)")")
                        if kind == "bond" || kind == "locked" {
                            Button("Lock bond \(id)") { Task { await lock(id) } }
                        } else {
                            Button("Subscribe") { Task { await subscribe(id) } }
                        }
                    }
                }
            }
            if !note.isEmpty {
                Section { Text(note) }
            }
        }
        .navigationTitle("Account")
        .task { await loadHome() }
    }

    private func saveProfile() async {
        do {
            _ = try await client.call(action: "profile", data: [
                "displayName": displayName,
                "email": email,
                "wardId": wardId,
                "pollingUnitId": pollingUnitId,
                "areaKind": areaKind,
                "partyCode": declareParty ? partyCode : "",
                "partyAgent": declareParty && partyAgent,
            ])
            note = "Account saved. The role is both."
        } catch {
            note = error.localizedDescription
        }
    }

    private func loadHome() async {
        do {
            let home = try await client.call(action: "home") as? [String: Any]
            let member = home?["member"] as? [String: Any]
            let kobo = (member?["wallet_kobo"] as? NSNumber)?.intValue ?? 0
            let level = member?["plan"] as? String ?? ""
            memberPlan = level
            let until = member?["membership_until"] as? String ?? ""
            wallet = level.isEmpty ? "₦\(kobo / 100). No 2-year membership yet." : "₦\(kobo / 100). Membership \(level) until \(until)."
            let listed = home?["userGroups"] as? [[String: Any]] ?? []
            groups = listed.compactMap { row in
                guard let id = row["id"] as? Int, let name = row["name"] as? String else { return nil }
                return (id, name)
            }
            if boardGroup == 0, let first = groups.first { boardGroup = first.0 }
            await loadBoard()
            if level == "country" || level == "extra" || level == "presidential" {
                await loadCodes()
            } else {
                codeStats = []
            }
        } catch {
            note = error.localizedDescription
        }
    }

    private func suggestGroups(_ query: String) async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { groupHits = []; return }
        do {
            let parsed = try await client.call(action: "group-suggest", data: ["query": trimmed])
            let rows = parsed as? [[String: Any]] ?? []
            groupHits = rows.prefix(6).compactMap { row in
                guard let id = row["id"] as? Int, let name = row["name"] as? String else { return nil }
                return (id, name)
            }
        } catch {
            groupHits = []
        }
    }

    private func loadBoard() async {
        do {
            let parsed = try await client.call(action: "group-board")
            notes = parsed as? [[String: Any]] ?? []
        } catch {
            note = error.localizedDescription
        }
    }

    private func loadCodes() async {
        do {
            let parsed = try await client.call(action: "my-codes") as? [String: Any]
            let rows = parsed?["codes"] as? [[String: Any]] ?? []
            codeStats = rows.map { row in
                let code = row["code"] as? String ?? ""
                let people = (row["people"] as? NSNumber)?.intValue ?? (row["people"] as? Int ?? 0)
                let earned = (row["earned_kobo"] as? NSNumber)?.intValue ?? (row["earned_kobo"] as? Int ?? 0)
                let status = row["status"] as? String ?? ""
                return "\(code) · \(people) subscribed · ₦\(earned / 100) credited · \(status)"
            }
        } catch {
            note = error.localizedDescription
        }
    }

    private func issueCode() async {
        do {
            let share = min(25, max(0, Int(buyerShare) ?? 25))
            let parsed = try await client.call(action: "issue-code", data: ["code": resellerCode.uppercased(), "buyerPercent": share]) as? [String: Any]
            note = "Code \(parsed?["code"] as? String ?? resellerCode) is live. Buyer \(share)%. You \(25 - share)%."
            resellerCode = ""
            await loadCodes()
        } catch {
            note = error.localizedDescription
        }
    }

    private func pay(purpose: String) async {
        var data: [String: Any] = ["purpose": purpose, "origin": client.deskURL]
        if purpose == "wallet" { data["amountKobo"] = (Int(naira) ?? 0) * 100 }
        if purpose == "onboard" {
            data["plan"] = membershipPlan
            if membershipPlan == "zones" { data["zones"] = secondZone }
            if !discountCode.isEmpty { data["code"] = discountCode.uppercased() }
        }
        await run("pay", data)
    }

    private func resolve() async {
        await run("resolve", ["bankCode": bankCode, "accountNumber": accountNumber])
    }

    private func cashOut() async {
        await run("cashout", [
            "amountKobo": (Int(naira) ?? 0) * 100,
            "bankCode": bankCode,
            "accountNumber": accountNumber,
        ])
    }

    private func sponsor() async {
        var data: [String: Any] = [
            "purpose": "sponsor",
            "origin": client.deskURL,
            "amountKobo": (Int(naira) ?? 0) * 100,
            "pollingUnitId": pollingUnitId,
            "mode": mode,
            "lockKobo": mode == "bond" ? (Int(lockNaira) ?? 0) * 100 : 0,
            "startsAt": starts,
            "endsAt": ends,
        ]
        if who == "group" {
            if pickedGroup <= 0 { note = "Select a user group from the six names."; return }
            data["groupId"] = pickedGroup
        }
        await run("pay", data)
    }

    private func loadJobs() async {
        do {
            let parsed = try await client.call(action: "jobs", data: ["mode": ""])
            jobs = parsed as? [[String: Any]] ?? []
            note = jobs.isEmpty ? "No sponsorship is open in your ward." : "\(jobs.count) open."
        } catch {
            note = error.localizedDescription
        }
    }

    private func locateReceive() async {
        let fix = await BroadcastLocator().locate()
        guard let fix else {
            note = "This location was not found."
            return
        }
        do {
            let parsed = try await client.call(action: "locate", data: ["lat": fix.coordinate.latitude, "lng": fix.coordinate.longitude]) as? [String: Any]
            receiveUnit = parsed?["unit"] as? String ?? ""
            note = (parsed?["note"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? receiveUnit
        } catch {
            note = error.localizedDescription
        }
    }

    private func searchReceive() async {
        var data: [String: Any] = ["pollingUnitId": receiveUnit]
        if !receiveFrom.isEmpty { data["startsAt"] = receiveFrom }
        if !receiveTo.isEmpty { data["endsAt"] = receiveTo }
        if !receiveQuality.isEmpty { data["quality"] = receiveQuality }
        if !receiveCamera.isEmpty { data["camera"] = receiveCamera }
        do {
            let parsed = try await client.call(action: "search-videos", data: data) as? [String: Any]
            receiveRows = parsed?["videos"] as? [[String: Any]] ?? []
            note = receiveRows.isEmpty ? "No recordings in this window." : "\(receiveRows.count) recordings."
        } catch {
            note = error.localizedDescription
        }
    }

    private func lock(_ id: Int) async { await run("lock", ["sponsorshipId": id]) }
    private func subscribe(_ id: Int) async { await run("subscribe", ["sponsorshipId": id]) }

    private func run(_ action: String, _ data: [String: Any]) async {
        do {
            let parsed = try await client.call(action: action, data: data)
            if let object = parsed as? [String: Any], let url = object["url"] as? String {
                note = "Open Paystack: \(url)"
            } else if let object = parsed as? [String: Any], let name = object["accountName"] as? String {
                note = "Account name: \(name)"
            } else {
                note = "Done."
                await loadHome()
            }
        } catch {
            note = error.localizedDescription
        }
    }
}
