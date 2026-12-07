import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import QtPositioning
import org.kde.kirigami as Kirigami
import org.kde.kcmutils as KCM

// Settings page.
//
// However the location is chosen - ZIP lookup, GeoClue, or typed coordinates -
// the result is just a latitude/longitude saved in the widget's config. The ZIP
// lookup therefore only happens when you press "Look up"; afterwards the
// coordinates are cached and the widget never touches the network.
KCM.SimpleKCM {
    id: page

    // Plasma binds cfg_<name> to the matching entry in config/main.xml and saves
    // them on Apply/OK. The ...Default twins are used by the "Defaults" button.
    property int cfg_dateFormat: 0
    property int cfg_dateFormatDefault: 0
    property string cfg_fontFamily: ""
    property string cfg_fontFamilyDefault: ""
    property int cfg_fontSize: 0
    property int cfg_fontSizeDefault: 0
    property bool cfg_locationSet: false
    property bool cfg_locationSetDefault: false
    property double cfg_latitude: 0
    property double cfg_latitudeDefault: 0
    property double cfg_longitude: 0
    property double cfg_longitudeDefault: 0
    property string cfg_zipCode: ""
    property string cfg_zipCodeDefault: ""
    property string cfg_placeName: ""
    property string cfg_placeNameDefault: ""

    // Transient UI state
    property bool busy: false            // ZIP lookup in flight
    property bool detecting: false       // GeoClue request in flight
    property bool coordsEdited: false    // lat/lon text fields touched by the user
    property var activeRequest: null
    property string statusText: ""
    property bool statusIsError: false

    function setStatus(text, isError) {
        page.statusText = text;
        page.statusIsError = isError;
    }

    function round4(x) {
        return Math.round(x * 10000) / 10000;   // ~11 m; plenty for sunrise/sunset
    }

    function setLocation(lat, lon, name, zip) {
        page.cfg_latitude = round4(lat);
        page.cfg_longitude = round4(lon);
        page.cfg_placeName = name;
        page.cfg_zipCode = zip;
        page.cfg_locationSet = true;
    }

    // ---- ZIP code -> coordinates (online, once) ----------------------------------------
    function lookupZip() {
        var zip = zipField.text.trim();
        if (!/^[0-9]{5}$/.test(zip)) {
            setStatus(i18n("Enter a 5-digit US ZIP code."), true);
            return;
        }
        if (page.busy) {
            return;
        }
        page.busy = true;
        setStatus(i18n("Looking up %1…", zip), false);

        var xhr = new XMLHttpRequest();
        page.activeRequest = xhr;
        xhr.onreadystatechange = function () {
            if (xhr.readyState !== XMLHttpRequest.DONE) {
                return;
            }
            if (page.activeRequest !== xhr) {
                return;   // timed out or superseded
            }
            page.activeRequest = null;
            lookupTimeout.stop();
            page.busy = false;

            if (xhr.status === 200) {
                try {
                    var data = JSON.parse(xhr.responseText);
                    var place = data.places[0];
                    var lat = parseFloat(place.latitude);
                    var lon = parseFloat(place.longitude);
                    if (isNaN(lat) || isNaN(lon)) {
                        throw new Error("no coordinates");
                    }
                    var name = place["place name"] + ", " + place["state abbreviation"];
                    page.setLocation(lat, lon, name, zip);
                    page.setStatus(i18n("Found %1. Press Apply to save.", name), false);
                } catch (e) {
                    page.setStatus(i18n("The lookup service returned something unexpected. Enter coordinates manually instead."), true);
                }
            } else if (xhr.status === 404) {
                page.setStatus(i18n("ZIP code %1 was not found.", zip), true);
            } else {
                page.setStatus(i18n("Lookup failed. Check your internet connection, or enter coordinates manually."), true);
            }
        };
        xhr.open("GET", "https://api.zippopotam.us/us/" + zip);
        xhr.setRequestHeader("Accept", "application/json");
        xhr.send();
        lookupTimeout.restart();
    }

    Timer {
        id: lookupTimeout
        interval: 12000
        onTriggered: {
            if (page.activeRequest !== null) {
                var stale = page.activeRequest;
                page.activeRequest = null;
                try { stale.abort(); } catch (e) { }
                page.busy = false;
                page.setStatus(i18n("The lookup timed out. Check your internet connection, or enter coordinates manually."), true);
            }
        }
    }

    // ---- Manual coordinates ----------------------------------------------------------------
    function applyManualCoordinates() {
        if (!page.coordsEdited) {
            return;
        }
        var lat = parseFloat(latField.text.replace(",", "."));
        var lon = parseFloat(lonField.text.replace(",", "."));
        if (isNaN(lat) || isNaN(lon)) {
            return;   // wait until both fields hold numbers
        }
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            setStatus(i18n("Latitude must be between -90 and 90, and longitude between -180 and 180."), true);
            return;
        }
        page.coordsEdited = false;
        setLocation(lat, lon, i18n("Manual coordinates"), "");
        setStatus(i18n("Coordinates set. Press Apply to save."), false);
    }

    // ---- GeoClue (via Qt Positioning) ----------------------------------------------------------
    function startDetect() {
        if (!geo.valid) {
            setStatus(i18n("No location service is available on this system (is GeoClue installed and running?). Use a ZIP code instead."), true);
            return;
        }
        page.detecting = true;
        setStatus(i18n("Asking the system location service…"), false);
        detectTimeout.restart();
        geo.start();
    }

    function stopDetect() {
        detectTimeout.stop();
        geo.stop();
        page.detecting = false;
    }

    function handleFix() {
        if (!page.detecting) {
            return;
        }
        var pos = geo.position;
        if (!pos.latitudeValid || !pos.longitudeValid) {
            return;
        }
        stopDetect();
        setLocation(pos.coordinate.latitude, pos.coordinate.longitude, i18n("Detected automatically"), "");
        setStatus(i18n("Location detected. Press Apply to save."), false);
    }

    function handleSourceError() {
        if (!page.detecting || geo.sourceError === PositionSource.NoError) {
            return;
        }
        var denied = geo.sourceError === PositionSource.AccessError;
        stopDetect();
        if (denied) {
            setStatus(i18n("The system location service denied access. GeoClue may need to be told to allow Plasma (see the README). You can use a ZIP code instead."), true);
        } else {
            setStatus(i18n("The system location service reported an error. Use a ZIP code instead."), true);
        }
    }

    PositionSource {
        id: geo
        active: false
        updateInterval: 1000
        preferredPositioningMethods: PositionSource.AllPositioningMethods
        onPositionChanged: page.handleFix()
        onSourceErrorChanged: page.handleSourceError()
    }

    Timer {
        id: detectTimeout
        interval: 20000
        onTriggered: {
            if (page.detecting) {
                page.stopDetect();
                page.setStatus(i18n("No location fix arrived. Use a ZIP code instead."), true);
            }
        }
    }

    // ---- UI ---------------------------------------------------------------------------------------
    Kirigami.FormLayout {

        QQC2.ComboBox {
            Kirigami.FormData.label: i18n("Date format:")
            model: [i18n("M/D/YY  (12/6/26)"), i18n("DD Mon YYYY  (06 Dec 2026)")]
            currentIndex: page.cfg_dateFormat
            onActivated: page.cfg_dateFormat = currentIndex
        }

        Item {
            Kirigami.FormData.isSection: true
            Kirigami.FormData.label: i18n("Location")
        }

        RowLayout {
            Kirigami.FormData.label: i18n("ZIP code (US):")
            spacing: Kirigami.Units.smallSpacing

            QQC2.TextField {
                id: zipField
                text: page.cfg_zipCode
                placeholderText: i18n("5 digits")
                maximumLength: 5
                inputMethodHints: Qt.ImhDigitsOnly
                validator: RegularExpressionValidator { regularExpression: /^[0-9]{0,5}$/ }
                Layout.preferredWidth: Kirigami.Units.gridUnit * 6
                onAccepted: page.lookupZip()
            }
            QQC2.Button {
                icon.name: "edit-find"
                text: page.busy ? i18n("Looking up…") : i18n("Look up")
                enabled: !page.busy && zipField.text.length === 5
                onClicked: page.lookupZip()
            }
        }

        QQC2.Button {
            Kirigami.FormData.label: i18n("Automatic:")
            icon.name: "find-location"
            text: page.detecting ? i18n("Detecting…") : i18n("Detect automatically")
            enabled: !page.detecting
            onClicked: page.startDetect()
        }

        QQC2.TextField {
            id: latField
            Kirigami.FormData.label: i18n("Latitude:")
            text: page.cfg_locationSet ? Number(page.cfg_latitude).toFixed(4) : ""
            placeholderText: i18n("e.g. 40.7128")
            validator: RegularExpressionValidator { regularExpression: /^-?[0-9]{0,2}(\.[0-9]{0,6})?$/ }
            Layout.preferredWidth: Kirigami.Units.gridUnit * 8
            onTextEdited: page.coordsEdited = true
            onEditingFinished: page.applyManualCoordinates()
        }

        QQC2.TextField {
            id: lonField
            Kirigami.FormData.label: i18n("Longitude:")
            text: page.cfg_locationSet ? Number(page.cfg_longitude).toFixed(4) : ""
            placeholderText: i18n("e.g. -74.0060 (west is negative)")
            validator: RegularExpressionValidator { regularExpression: /^-?[0-9]{0,3}(\.[0-9]{0,6})?$/ }
            Layout.preferredWidth: Kirigami.Units.gridUnit * 8
            onTextEdited: page.coordsEdited = true
            onEditingFinished: page.applyManualCoordinates()
        }

        QQC2.Label {
            Kirigami.FormData.label: i18n("Current location:")
            Layout.maximumWidth: Kirigami.Units.gridUnit * 22
            wrapMode: Text.WordWrap
            text: page.cfg_locationSet
                ? i18n("%1 (%2, %3)",
                       page.cfg_placeName.length > 0 ? page.cfg_placeName : i18n("Custom coordinates"),
                       Number(page.cfg_latitude).toFixed(4),
                       Number(page.cfg_longitude).toFixed(4))
                : i18n("Not set yet")
        }

        QQC2.Label {
            visible: page.statusText.length > 0
            Layout.maximumWidth: Kirigami.Units.gridUnit * 22
            wrapMode: Text.WordWrap
            color: page.statusIsError ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.textColor
            text: page.statusText
        }

        QQC2.ComboBox {
            id: fontCombo
            Kirigami.FormData.label: i18n("Font:")
            model: [i18n("System default")].concat(Qt.fontFamilies())
            currentIndex: Math.max(0, model.indexOf(page.cfg_fontFamily))
            onActivated: page.cfg_fontFamily = currentIndex === 0 ? "" : model[currentIndex]
        }
        QQC2.SpinBox {
            Kirigami.FormData.label: i18n("Font size:")
            from: 0
            to: 72
            stepSize: 1
            value: page.cfg_fontSize
            onValueModified: page.cfg_fontSize = value
            textFromValue: function(value) {
                return value === 0 ? i18n("System default") : i18n("%1 pt", value);
            }
        }
    }
}
