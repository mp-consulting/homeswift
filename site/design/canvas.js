(() => {
  const { el } = HomeswiftCommon;
  const { t } = HomeswiftI18n;
  const canvas = document.getElementById("preview");
  const emit = (data) => canvas.dispatchEvent(new CustomEvent("design-event", { detail: data }));
  let accessory;
  window.designApplyWrite = (body) => {
    const owner = accessory?.services.find((one) => (one.subtype || one.type) === body.service);
    if (!owner) return;
    const changes = [{ service: body.service, characteristic: body.characteristic, value: body.value }];
    const pair = { "Target Door State": "Current Door State", "Lock Target State": "Lock Current State", "Target Position": "Current Position" }[body.characteristic];
    if (pair && owner.characteristics.some((one) => one.type === pair)) changes.push({ service: body.service, characteristic: pair, value: body.value });
    for (const change of changes) HomeswiftWidgets.event({ id: accessory.id, ...change });
    emit({ type: "design-action", changes });
  };
  const sizeNames = { small: t("Small"), medium: t("Medium"), large: t("Large"), xlarge: t("Extra large") };
  const stateNames = { normal: t("Normal"), paused: t("Paused"), unavailable: t("No Response"), readonly: t("Read only"), long: t("Long name") };
  // A state is the same accessory as a plugin pausing it, HomeKit losing it, a read-only grant, or a long name would leave it.
  function variant(base, state) {
    const one = structuredClone(base);
    if (state === "paused") one.paused = true;
    if (state === "unavailable") one.unavailable = true;
    if (state === "readonly") for (const s of one.services) for (const c of s.characteristics) c.permissions = c.permissions.filter((p) => p !== "pw");
    if (state === "long") one.name = t("{name} in the upstairs guest bedroom, by the window", { name: one.name });
    return one;
  }
  function widget(one, size, single) {
    const wall = el("div", { class: "wall" });
    const actions = () => [{ label: t("Size"), choices: HomeswiftWidgets.sizes.map((choice) => ({ label: sizeNames[choice], badge: ({ small: "S", medium: "M", large: "L", xlarge: "XL" })[choice], checked: choice === size,
      onSelect: () => emit({ type: "design-size", size: choice }) })) }];
    wall.append(HomeswiftWidgets.card(one, { size, actions: single ? actions : undefined }));
    return wall;
  }
  function row(one) {
    const card = el("div", { class: "card characteristic-demo" });
    const service = one.services[0], characteristic = service.characteristics[0];
    const control = characteristic.protocolOnly ? el("div") : HomeswiftWidgets.characteristicRow(one, service, characteristic);
    if (control.childElementCount) { control.inert = !!one.paused; card.append(control); }
    else card.append(el("p", { class: "protocol-note", text: t(characteristic.protocolOnly ? "This protocol field has no standalone control. It stays out of everyday accessory controls." : "This characteristic has no standalone control in this state.") }));
    return card;
  }
  function render(message) {
    document.documentElement.dataset.theme = message.theme;
    const layout = message.kind === "widget" || message.layout !== "sizes" ? message.layout : "single";
    // In a grid every card answers as it would in its own state: the transport refuses only a single unavailable one.
    window.designDemoState = layout === "single" ? message.state : "normal";
    accessory = structuredClone(message.accessory);
    const view = document.getElementById("view");
    view.replaceChildren();
    view.classList.toggle("design-grid", layout !== "single");
    const draw = (one, size, single) => message.kind === "widget" ? widget(one, size, single) : row(one);
    if (layout === "sizes") {
      for (const size of HomeswiftWidgets.sizes) view.append(el("figure", { class: "design-variant" }, el("figcaption", { text: sizeNames[size] }), draw(variant(accessory, message.state), size, false)));
    } else if (layout === "states") {
      for (const state of Object.keys(stateNames)) view.append(el("figure", { class: "design-variant" }, el("figcaption", { text: stateNames[state] }), draw(variant(accessory, state), message.size, false)));
    } else view.append(draw(variant(accessory, message.state), message.size, true));
    emit({ type: "design-rendered" });
  }
  // A tap on a hold button (unlock, open, disarm) that was let go too soon: the widget says so, the explorer logs it.
  canvas.addEventListener("hold-incomplete", () => emit({ type: "design-hold-incomplete" }));
  window.HomeswiftDesignCanvas = {
    render,
    setValue(change) { if (accessory) HomeswiftWidgets.event({ id: accessory.id, ...change }); },
  };
})();
