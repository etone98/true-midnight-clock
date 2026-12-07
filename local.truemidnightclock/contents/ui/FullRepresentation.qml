import QtQuick
import QtQuick.Layouts
import org.kde.plasma.plasmoid
import org.kde.plasma.components as PlasmaComponents
import org.kde.kirigami as Kirigami

// Popup shown on click: the next sunrise or sunset, on the true clock and the
// system clock. Uses the same font family and size as the panel text.
Item {
    id: full

    property bool configured: false
    property bool hasEvent: false
    property string eventName: ""
    property string eventTrueText: ""
    property string eventSystemText: ""

    // ---- Font (same settings as the panel) -------------------------------------
    readonly property string fontFamily: Plasmoid.configuration.fontFamily !== ""
    ? Plasmoid.configuration.fontFamily
    : Kirigami.Theme.defaultFont.family

    readonly property real systemPoints: Kirigami.Theme.defaultFont.pointSize > 0
    ? Kirigami.Theme.defaultFont.pointSize : 10
    readonly property real bodyPoints: Plasmoid.configuration.fontSize > 0
    ? Plasmoid.configuration.fontSize : systemPoints
    readonly property real headingPoints: bodyPoints * 1.3

    // Grow the popup with the font so larger text isn't clipped.
    readonly property real sizeScale: Math.max(1, bodyPoints / systemPoints)

    Layout.minimumWidth: Kirigami.Units.gridUnit * 15 * sizeScale
    Layout.preferredWidth: Kirigami.Units.gridUnit * 15 * sizeScale
    Layout.minimumHeight: Kirigami.Units.gridUnit * 6 * sizeScale
    Layout.preferredHeight: Kirigami.Units.gridUnit * 6 * sizeScale

    function openConfig() {
        try {
            Plasmoid.internalAction("configure").trigger();
        } catch (e) {
            console.warn("True Midnight Clock: could not open settings automatically - right-click the widget and choose Configure.");
        }
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: Kirigami.Units.largeSpacing
        spacing: Kirigami.Units.smallSpacing

        Item { Layout.fillHeight: true }

        // Normal state: "Sunset at 16:37" / "(system 4:11 PM)"
        Kirigami.Heading {
            visible: full.configured && full.hasEvent
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            level: 2
            font.family: full.fontFamily
            font.pointSize: full.headingPoints
            text: i18n("%1 at %2", full.eventName, full.eventTrueText)
        }
        PlasmaComponents.Label {
            visible: full.configured && full.hasEvent
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            opacity: 0.75
            font.family: full.fontFamily
            font.pointSize: full.bodyPoints
            text: i18n("(system %1)", full.eventSystemText)
        }

        // Only reachable at extreme latitudes.
        PlasmaComponents.Label {
            visible: full.configured && !full.hasEvent
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            wrapMode: Text.WordWrap
            font.family: full.fontFamily
            font.pointSize: full.bodyPoints
            text: i18n("No sunrise or sunset ahead")
        }

        // Not configured yet.
        PlasmaComponents.Label {
            visible: !full.configured
            Layout.fillWidth: true
            horizontalAlignment: Text.AlignHCenter
            wrapMode: Text.WordWrap
            font.family: full.fontFamily
            font.pointSize: full.bodyPoints
            text: i18n("Set your location to start the clock.")
        }
        PlasmaComponents.Button {
            visible: !full.configured
            Layout.alignment: Qt.AlignHCenter
            icon.name: "configure"
            font.family: full.fontFamily
            font.pointSize: full.bodyPoints
            text: i18n("Configure…")
            onClicked: full.openConfig()
        }

        Item { Layout.fillHeight: true }
    }
}
