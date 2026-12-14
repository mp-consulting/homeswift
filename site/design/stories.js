// Stories use the generated HAP contracts and the real production renderer.
(() => {
  const { characteristics, services } = HomeswiftDesignCatalog;
  const byID = new Map(characteristics.map((one) => [one.id, one]));
  const security = new Set(["lockTargetState", "targetDoorState", "securitySystemTargetState"]);
  const defaults = { on: true, active: 1, brightness: 75, hue: 35, saturation: 65, colorTemperature: 250,
    currentTemperature: 21.5, targetTemperature: 22, currentRelativeHumidity: 48, batteryLevel: 82,
    currentHeaterCoolerState: 2, targetHeaterCoolerState: 1, heatingThresholdTemperature: 22, coolingThresholdTemperature: 24,
    currentAirPurifierState: 2, targetAirPurifierState: 1, airQuality: 1, rotationSpeed: 40, targetFanState: 1, currentFanState: 2,
    currentPosition: 60, targetPosition: 60, positionState: 2, currentDoorState: 1, targetDoorState: 1,
    lockCurrentState: 1, lockTargetState: 1, securitySystemCurrentState: 3, securitySystemTargetState: 3,
    setDuration: 600, remainingDuration: 0, valveType: 1, filterLifeLevel: 85, activeIdentifier: 1, configuredName: "Demo accessory" };
  function characteristic(id, value) {
    const definition = byID.get(id);
    if (!definition) throw new Error(`Unknown characteristic: ${id}`);
    const fallback = definition.format === "bool" ? false : definition.format === "string" ? "Demo value"
      : ["tlv8", "data"].includes(definition.format) ? "" : definition.validValues?.[0] ?? definition.minValue ?? 0;
    return { ...structuredClone(definition), security: security.has(id), value: value ?? defaults[id] ?? fallback };
  }
  function service(id, ids, primary = true, extra = {}) {
    const definition = services.find((one) => one.id === id);
    return { type: definition.name, name: definition.name, primary, characteristics: ids.map((id) => characteristic(id)), ...extra };
  }
  // Each widget: its story, the words people search it by (HomeKit's own and everyday ones), its services, and the
  // rules that are true of this widget. The size rule is shared, so the explorer shows it once under every widget.
  const specs = [
    { id: "light", name: "Light", description: "Brightness, colour and white temperature.", category: "lightbulb", keywords: "lightbulb lamp bulb dimmer colour color",
      services: [["lightbulb", ["on", "brightness", "hue", "saturation", "colorTemperature"]]],
      rules: ["Brightness is a slider; holding the tile opens a picker of colour swatches, or of whites when the light takes no hue.",
        "HomeKit stores white temperature in mireds; the widget shows Kelvin (1,000,000 ÷ mireds, so 250 mireds is 4000 K).",
        "Adaptive Lighting shows as a state that can be resumed, not as a control of its own."] },
    { id: "climate", name: "Climate", description: "Temperature, setpoints and heating or cooling modes.", category: "airConditioner", keywords: "thermostat heater cooler air conditioner heating cooling temperature",
      services: [["heaterCooler", ["active", "currentHeaterCoolerState", "targetHeaterCoolerState", "currentTemperature", "heatingThresholdTemperature", "coolingThresholdTemperature", "rotationSpeed", "swingMode"]]],
      rules: ["The − and + buttons step the setpoint by 0.5 °, whatever finer step the accessory accepts.",
        "Modes are one segmented choice: Auto, Heat and Cool. Auto shows both thresholds; Heat and Cool show the one they aim for.",
        "HomeKit stores Celsius; temperatures follow the Celsius or Fahrenheit preference."] },
    { id: "air-purifier", name: "Air purifier", description: "Air quality, speed, modes and filter life.", category: "airPurifier", keywords: "purifier air quality filter",
      services: [["airPurifier", ["active", "currentAirPurifierState", "targetAirPurifierState", "rotationSpeed", "swingMode"]], ["airQualitySensor", ["airQuality"]], ["humiditySensor", ["currentRelativeHumidity"]], ["filterMaintenance", ["filterLifeLevel", "filterChangeIndication"]]],
      rules: ["Speed is a slider; Auto and Manual are a segmented choice.",
        "Air quality is a named state, never a bare number; filter life is a percentage that warns when the filter needs changing."] },
    { id: "fan", name: "Fan", description: "Speed, direction, modes and swing.", category: "fan", keywords: "fan ventilator speed",
      services: [["fanv2", ["active", "currentFanState", "targetFanState", "rotationSpeed", "rotationDirection", "swingMode"]]],
      rules: ["Speed is a slider; direction and swing appear only when the fan has them."] },
    { id: "cover", name: "Shutter", description: "Position, tilt and a direct manipulation shade.", category: "windowCovering", keywords: "blind shade curtain window covering shutter",
      services: [["windowCovering", ["currentPosition", "targetPosition", "positionState", "holdPosition", "currentHorizontalTiltAngle", "targetHorizontalTiltAngle"]]],
      rules: ["Drag the shade to set a position; Open, Stop and Close are direct actions.",
        "While it moves, the status says which way and to what position."] },
    { id: "gate", name: "Gate", description: "Hold to open; tap to close.", category: "garageDoorOpener", keywords: "garage door opener gate",
      services: [["garageDoorOpener", ["currentDoorState", "targetDoorState", "obstructionDetected"]]],
      rules: ["Opening requires a deliberate hold; closing is a tap.",
        "An obstruction shows as an alert, not as a quiet status."] },
    { id: "lock", name: "Lock", description: "Hold to unlock; tap to lock.", category: "doorLock", keywords: "door lock deadbolt",
      services: [["lockMechanism", ["lockCurrentState", "lockTargetState"]]],
      rules: ["Unlocking requires a deliberate hold; locking is a tap.",
        "A jammed or unknown lock shows that state as it is; the widget never guesses."] },
    { id: "alarm", name: "Alarm", description: "Arming modes and a deliberate disarm action.", category: "securitySystem", keywords: "alarm security system arm disarm",
      services: [["securitySystem", ["securitySystemCurrentState", "securitySystemTargetState"]]],
      rules: ["Disarming requires a deliberate hold; arming modes are direct choices.",
        "A triggered alarm uses the error colour."] },
    { id: "valve", name: "Valve", description: "A timed run with a countdown and duration choices.", category: "sprinkler", keywords: "valve sprinkler irrigation faucet tap water",
      services: [["valve", ["active", "inUse", "valveType", "setDuration", "remainingDuration"]]],
      rules: ["A run lasts the chosen duration; the countdown follows Remaining Duration."] },
    { id: "switch", name: "Switch", description: "A simple power action and clear on/off state.", category: "outlet", keywords: "outlet plug socket switch power",
      services: [["outlet", ["on", "outletInUse"]]],
      rules: ["A tap turns it on or off; In use says whether something draws power."] },
    { id: "switch-group", name: "Switch group", description: "Multiple independent switches in one accessory.", category: "switch", keywords: "switches multiple outlets power strip",
      services: [["switch", ["on"]], ["switch", ["on"]], ["switch", ["on"]]],
      rules: ["Each switch keeps its own name and its own on/off action."] },
    { id: "sensor", name: "Sensor", description: "Readings with units, quality states and battery life.", category: "sensor", keywords: "sensor temperature humidity battery thermometer",
      services: [["temperatureSensor", ["currentTemperature"]], ["humiditySensor", ["currentRelativeHumidity"]], ["battery", ["batteryLevel", "statusLowBattery", "chargingState"]]],
      rules: ["Readings carry their unit; states use their names.", "A low battery shows as a warning, not only as a figure."] },
    { id: "television", name: "Television", description: "Inputs, volume and remote keys.", category: "television", keywords: "tv television remote input hdmi speaker volume",
      services: [["television", ["active", "activeIdentifier", "remoteKey"]], ["televisionSpeaker", ["mute", "volumeSelector", "volumeControlType"]]],
      rules: ["Inputs are a menu of the television's input sources; volume uses the speaker's steps.", "Each remote key sends one command."] },
    { id: "camera", name: "Camera", description: "A demonstration still using the real camera view.", category: "ipCamera", keywords: "camera doorbell motion video",
      services: [["motionSensor", ["motionDetected"]]],
      rules: ["This preview shows a drawn still; no camera is contacted.", "Motion shows on the tile as it happens."] },
  ];
  const widgets = specs.map(({ id, name, description, category, keywords, services: definitions, rules }) => ({ id: `widget/${id}`, kind: "widget", name, description, category, keywords, rules,
    build() {
      const accessory = { id: `Design:${id}`, name, category, manufacturer: "Homeswift", model: "Design preview", platformName: "Demo", services: definitions.map(([key, ids], index) => service(key, ids, index === 0, { subtype: `${key}-${index}` })) };
      if (id === "light") {
        accessory.services[0].adaptiveLighting = { active: false, resumable: true };
        accessory.services[0].characteristics.push(characteristic("characteristicValueActiveTransitionCount", 0));
      }
      if (id === "camera") accessory.camera = true;
      if (id === "switch-group") accessory.services.forEach((one, index) => { one.name = `Switch ${index + 1}`; one.number = index + 1; one.characteristics[0].value = index === 0; });
      if (id === "television") for (let index = 1; index <= 2; index++) accessory.services.push(service("inputSource", ["identifier", "configuredName", "currentVisibilityState"], false, { name: `HDMI ${index}`, subtype: `input-${index}`, characteristics: [characteristic("identifier", index), characteristic("configuredName", `HDMI ${index}`), characteristic("currentVisibilityState", 0)] }));
      return accessory;
    },
  }));
  function rowStory(id) {
    const c = characteristic(id);
    const owner = services.find((one) => one.id === c.services[0]);
    const accessory = { id: `Design:${id}`, name: "Demo accessory", category: "other", services: [{ type: owner?.name || "Custom", primary: true, subtype: "preview", characteristics: [c] }] };
    if (id === "activeIdentifier") for (let value = 1; value <= 2; value++) accessory.services.push(service("inputSource", [], false, { subtype: `input-${value}`, characteristics: [characteristic("identifier", value), characteristic("configuredName", `HDMI ${value}`)] }));
    return accessory;
  }
  window.HomeswiftDesignStories = { widgets, characteristic, rowStory, byID, security };
})();
