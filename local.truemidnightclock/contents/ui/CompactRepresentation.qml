import QtQuick
import QtQuick.Layouts
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.components as PlasmaComponents
import org.kde.kirigami as Kirigami

// What appears in the panel: "<date> <HH:MM>" on one line in a horizontal panel,
// or date over time in a vertical panel. Colors come from the system theme.
// Font family and size come from the widget settings (family empty = system
// default; size 0 = system default size).
Item {
    id: compact

    property bool configured: false
    property string dateText: ""
    property string timeText: ""

    signal activated()

    readonly property bool vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical
    readonly property string separator: vertical ? "\n" : " "

    // ---- Font ----------------------------------------------------------------
    readonly property string fontFamily: Plasmoid.configuration.fontFamily !== ""
    ? Plasmoid.configuration.fontFamily
    : Kirigami.Theme.defaultFont.family

    readonly property real systemPoints: Kirigami.Theme.defaultFont.pointSize > 0
    ? Kirigami.Theme.defaultFont.pointSize : 10
    readonly property real fontPoints: Plasmoid.configuration.fontSize > 0
    ? Plasmoid.configuration.fontSize : systemPoints

    // The widest text we could show. The panel slot is sized from this so it
    // doesn't resize (and shuffle neighbouring widgets) as the digits change.
    readonly property string sampleDate: Plasmoid.configuration.dateFormat === 1 ? "00 Mmm 0000" : "00/00/00"
    readonly property string sizingText: configured ? sampleDate + separator + "00:00" : i18n("Set location")
    readonly property string shownText: configured ? dateText + separator + timeText : i18n("Set location")

    readonly property real wantedWidth: sizer.implicitWidth + Kirigami.Units.smallSpacing * 2
    readonly property real wantedHeight: sizer.implicitHeight

    // Size hints read by the panel.
    Layout.fillWidth: vertical
    Layout.fillHeight: !vertical
    Layout.minimumWidth: vertical ? Kirigami.Units.iconSizes.small : wantedWidth
    Layout.preferredWidth: vertical ? Kirigami.Units.iconSizes.medium : wantedWidth
    Layout.minimumHeight: vertical ? wantedHeight : Kirigami.Units.iconSizes.small
    Layout.preferredHeight: vertical ? wantedHeight : Kirigami.Units.iconSizes.medium

    // Invisible; exists only to measure the widest text. It must use the same
    // font as the visible label, or the panel slot will be the wrong width.
    PlasmaComponents.Label {
        id: sizer
        visible: false
        font.family: compact.fontFamily
        font.pointSize: compact.fontPoints
        text: compact.sizingText
    }

    PlasmaComponents.Label {
        anchors.fill: parent
        anchors.leftMargin: Kirigami.Units.smallSpacing
        anchors.rightMargin: Kirigami.Units.smallSpacing
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        wrapMode: Text.NoWrap
        textFormat: Text.PlainText
        font.family: compact.fontFamily
        font.pointSize: compact.fontPoints
        // Horizontal panel: use exactly the size you chose. Vertical panel: the
        // width is fixed by the panel, so shrink to fit if needed.
        fontSizeMode: compact.vertical ? Text.Fit : Text.FixedSize
        minimumPointSize: 6
        text: compact.shownText
    }

    // Click toggles the popup. (Hover is left alone so the panel tooltip works.)
    MouseArea {
        anchors.fill: parent
        onClicked: compact.activated()
    }
}
