import QtQuick
import org.kde.plasma.plasmoid
import "../code/truetime.js" as TrueTime

PlasmoidItem {
    id: root

    // ---- Settings ---------------------------------------------------------------
    readonly property bool configured: Plasmoid.configuration.locationSet
    readonly property real latitude: Plasmoid.configuration.latitude
    readonly property real longitude: Plasmoid.configuration.longitude

    // ---- Clock state --------------------------------------------------------------
    // The timer bumps `tick` once per displayed (true) minute. Everything below
    // reads it, so it all recomputes together; changing the location in the
    // settings recomputes it too, because the config values are read here as well.
    property int tick: 0

    readonly property var clockState: {
        void root.tick;
        if (!root.configured) {
            return null;
        }
        return TrueTime.computeState(Date.now(), root.latitude, root.longitude);
    }

    readonly property string timeText: clockState ? clockState.timeText : ""
    readonly property string dateText: clockState ? formatDate(clockState.dateMs) : ""

    // Next sunrise/sunset, expressed on both the true clock and the system clock.
    readonly property var nextEvent: clockState ? clockState.nextEvent : null
    readonly property string eventName: nextEvent
        ? (nextEvent.type === "sunrise" ? i18n("Sunrise") : i18n("Sunset"))
        : ""
    readonly property string eventTrueText: nextEvent ? nextEvent.trueText : ""
    readonly property string eventSystemText: nextEvent
        ? Qt.formatTime(new Date(nextEvent.ms), Locale.ShortFormat)
        : ""

    readonly property string eventSummary: !configured
        ? i18n("Location not set")
        : nextEvent
            ? i18n("%1 at %2 (system %3)", eventName, eventTrueText, eventSystemText)
            : i18n("No sunrise or sunset ahead")

    // Panel hover text
    toolTipMainText: eventSummary
    toolTipSubText: configured ? "" : i18n("Right-click and choose Configure to set your location")

    // ---- Date formatting -------------------------------------------------------------
    // `ms` is a timestamp inside the current true-clock day; its local calendar date
    // is the date to show, so the date rolls over at true midnight.
    function formatDate(ms) {
        var d = new Date(ms);
        if (Plasmoid.configuration.dateFormat === 1) {
            // DD Mon YYYY  ->  06 Dec 2026
            var dd = d.getDate();
            return (dd < 10 ? "0" : "") + dd + " "
                + Qt.locale().monthName(d.getMonth(), Locale.ShortFormat) + " "
                + d.getFullYear();
        }
        // M/D/YY  ->  12/6/26   (no leading zeroes on month or day)
        var yy = d.getFullYear() % 100;
        return (d.getMonth() + 1) + "/" + d.getDate() + "/" + (yy < 10 ? "0" : "") + yy;
    }

    // ---- Scheduling ----------------------------------------------------------------------
    // One-shot timer aimed at the instant the displayed minute changes. It is
    // re-aimed every time the state changes, so it stays in step with the stretched
    // true minutes and recovers on its own after suspend/resume.
    Timer {
        id: ticker
        repeat: false
        onTriggered: root.tick++
    }

    function reschedule() {
        var ms = root.clockState ? root.clockState.msToNextMinute : 60000;
        ticker.interval = Math.max(100, Math.ceil(ms));
        ticker.restart();
    }

    onClockStateChanged: reschedule()
    Component.onCompleted: reschedule()

    // ---- Representations -------------------------------------------------------------------
    compactRepresentation: CompactRepresentation {
        configured: root.configured
        dateText: root.dateText
        timeText: root.timeText
        onActivated: root.expanded = !root.expanded
    }

    fullRepresentation: FullRepresentation {
        configured: root.configured
        hasEvent: root.nextEvent !== null
        eventName: root.eventName
        eventTrueText: root.eventTrueText
        eventSystemText: root.eventSystemText
    }
}
