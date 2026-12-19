import Foundation

extension ReadOnlySession {
    /// The contract changes this phone understands, which the computer reads in its hello.
    nonisolated static let helloChanges: [String] = [
        PhoneContract.frameParts, PhoneContract.cardAnnotations, PhoneGoogleWords.signInReturn, PhoneContract.secretsAsk, PhoneContract.secretsBring,
        PhoneContract.cardAnswerSkipped, PhoneContract.cardDrafts, PhoneContract.settingsCurrent,
        PhoneContract.choiceAttachments, PhoneContract.cardAnsweredByCrewmate, PhoneContract.catchUpShown,
        PhoneContract.removalNotice,
        PhoneContract.crewGrouping, PhoneContract.automationSeveralTimes, PhoneContract.sentPictures,
        PhoneContract.sentFiles, PhoneContract.planStepsInBody, PhoneContract.projectFileRules,
        PhoneContract.pastCardFiles, PhoneContract.crewmateTranscriptTails,
        PhoneContract.homeMoveReachPhone, PhoneContract.screens,
        PhoneContract.cardPages,
    ]
}
