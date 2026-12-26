const MODULE_ID = "pf2e-alignment-tracker";
const STEP_SIZE = 5; // Cuánto se mueve por cada +1 punto (en una escala de -100 a 100)

/* -------------------------------------------- */
/*  Configuración del Módulo                    */
/* -------------------------------------------- */
Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "trackedActors", {
    name: "Actores Rastreados",
    scope: "world",
    config: false,
    type: Array,
    default: []
  });

  game.settings.register(MODULE_ID, "divineRollDC", {
    name: "CD base para hablar con la Deidad",
    hint: "Dificultad (DC) usada al tirar la Divine Skill en la hoja de personaje.",
    scope: "world",
    config: true,
    type: Number,
    default: 20
  });
});

/* -------------------------------------------- */
/*  Botón en la barra lateral (Solo GM)         */
/* -------------------------------------------- */
Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;
  const tokenControls = controls.find((c) => c.name === "token");
  if (tokenControls) {
    tokenControls.tools.push({
      name: "alignment-manager",
      title: "Gestor de Alineamiento (GM)",
      icon: "fas fa-balance-scale",
      button: true,
      visible: game.user.isGM,
      onClick: () => new AlignmentGMManager().render(true)
    });
  }
});

/* -------------------------------------------- */
/*  Utilidades de Coordenadas                   */
/* -------------------------------------------- */
function getAlignmentData(actor) {
  const data = actor.getFlag(MODULE_ID, "alignmentData") || {
    x: 0,
    y: 0,
    history: [{ x: 0, y: 0 }]
  };
  return foundry.utils.deepClone(data);
}

// Convierte coordenadas (-100 a 100) a porcentaje CSS dentro del círculo de la imagen
function toWheelPercent(x, y) {
  const radiusScale = 35; // Ajusta entre 32 y 38 si quieres calzar exacto con el borde dorado
  return {
    left: 50 + (x / 100) * radiusScale,
    top: 50 - (y / 100) * radiusScale
  };
}

// Limita el punto para que nunca se salga del círculo (radio 100)
function clampToCircle(x, y) {
  const dist = Math.hypot(x, y);
  if (dist > 100) {
    return { x: (x / dist) * 100, y: (y / dist) * 100 };
  }
  return { x, y };
}

/* -------------------------------------------- */
/*  Aplicación del GM (Drag & Drop + Puntos)    */
/* -------------------------------------------- */
class AlignmentGMManager extends Application {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "alignment-gm-manager",
      title: "Gestor de Alineamiento",
      template: `modules/${MODULE_ID}/templates/gm-manager.hbs`,
      width: 520,
      height: "auto",
      resizable: true,
      dragDrop: [{ dropSelector: ".alignment-drop-zone" }]
    });
  }

  getData() {
    const ids = game.settings.get(MODULE_ID, "trackedActors");
    const actors = ids
      .map((id) => game.actors.get(id))
      .filter((a) => a)
      .map((actor) => {
        const data = getAlignmentData(actor);
        return {
          id: actor.id,
          name: actor.name,
          img: actor.img,
          x: Math.round(data.x),
          y: Math.round(data.y)
        };
      });
    return { actors };
  }

  async _onDrop(event) {
    const data = TextEditor.getDragEventData(event);
    if (data.type !== "Actor") return;
    const actor = await fromUuid(data.uuid);
    if (!actor) return;

    const current = game.settings.get(MODULE_ID, "trackedActors");
    if (!current.includes(actor.id)) {
      current.push(actor.id);
      await game.settings.set(MODULE_ID, "trackedActors", current);
      this.render();
    }
  }

  activateListeners(html) {
    super.activateListeners(html);

    // Aplicar puntos de alineamiento
    html.find(".apply-alignment-btn").click(async (ev) => {
      const card = $(ev.currentTarget).closest(".actor-alignment-card");
      const actorId = card.data("actor-id");
      const actor = game.actors.get(actorId);
      if (!actor) return;

      const legal = Number(card.find('input[name="legal"]').val()) || 0;
      const neutral = Number(card.find('input[name="neutral"]').val()) || 0;
      const caotico = Number(card.find('input[name="caotico"]').val()) || 0;
      const bueno = Number(card.find('input[name="bueno"]').val()) || 0;
      const malo = Number(card.find('input[name="malo"]').val()) || 0;

      const data = getAlignmentData(actor);
      let newX = data.x + (caotico - legal) * STEP_SIZE;
      let newY = data.y + (bueno - malo) * STEP_SIZE;

      // Neutral atrae el punto hacia el centro (0, 0)
      if (neutral > 0) {
        const dist = Math.hypot(newX, newY);
        const pull = neutral * STEP_SIZE;
        if (dist <= pull) {
          newX = 0;
          newY = 0;
        } else if (dist > 0) {
          newX -= (newX / dist) * pull;
          newY -= (newY / dist) * pull;
        }
      }

      const clamped = clampToCircle(newX, newY);
      data.x = clamped.x;
      data.y = clamped.y;
      data.history.push({ x: data.x, y: data.y });

      await actor.setFlag(MODULE_ID, "alignmentData", data);
      ui.notifications.info(`Alineamiento de ${actor.name} actualizado.`);
      this.render();
    });

    // Fijar posición actual como punto de inicio (borra el rastro anterior)
    html.find(".reset-trail-btn").click(async (ev) => {
      const actorId = $(ev.currentTarget).closest(".actor-alignment-card").data("actor-id");
      const actor = game.actors.get(actorId);
      if (!actor) return;
      const data = getAlignmentData(actor);
      data.history = [{ x: data.x, y: data.y }];
      await actor.setFlag(MODULE_ID, "alignmentData", data);
      ui.notifications.info(`Punto de inicio reiniciado para ${actor.name}.`);
      this.render();
    });

    // Quitar personaje de la lista del GM
    html.find(".remove-actor-btn").click(async (ev) => {
      const actorId = $(ev.currentTarget).closest(".actor-alignment-card").data("actor-id");
      const current = game.settings.get(MODULE_ID, "trackedActors").filter((id) => id !== actorId);
      await game.settings.set(MODULE_ID, "trackedActors", current);
      this.render();
    });
  }
}

/* -------------------------------------------- */
/*  Pestaña en la Hoja de Personaje (PF2e)      */
/* -------------------------------------------- */
Hooks.on("renderCharacterSheetPF2e", async (app, html, data) => {
  const actor = app.actor;
  const nav = html.find("nav.sheet-navigation");
  const content = html.find("section.sheet-content");
  if (!nav.length || !content.length) return;

  // Evitar duplicados si se re-renderiza
  if (nav.find('a[data-tab="alignment-tracker"]').length) return;

  // 1. Añadir botón de pestaña
  nav.append(`
    <a class="item" data-tab="alignment-tracker" title="Alineamiento y Deidad">
      <i class="fas fa-balance-scale"></i>
    </a>
  `);

  // 2. Preparar datos del gráfico y rastro
  const alignData = getAlignmentData(actor);
  const currentPos = toWheelPercent(alignData.x, alignData.y);
  const startPoint = alignData.history[0] || { x: alignData.x, y: alignData.y };
  const startPos = toWheelPercent(startPoint.x, startPoint.y);

  // Puntos para la línea SVG (en coordenadas 0-100)
  const svgPoints = alignData.history
    .map((pt) => {
      const p = toWheelPercent(pt.x, pt.y);
      return `${p.left},${p.top}`;
    })
    .join(" ");

  // 3. Leer Deidad y Divine Skill en PF2e
  const deity = actor.deity;
  const deitySkills = deity?.system?.skill || [];
  const primarySkillSlug = deitySkills[0] || null;
  const skillObj = primarySkillSlug ? actor.skills[primarySkillSlug] : null;

  const templateData = {
    wheelImg: `modules/${MODULE_ID}/assets/alignment-wheel.jpg`,
    tokenImg: actor.prototypeToken?.texture?.src || actor.img,
    currentPos,
    startPos,
    svgPoints,
    hasHistory: alignData.history.length > 1,
    deityName: deity?.name || null,
    deityImg: deity?.img || null,
    skillSlug: primarySkillSlug,
    skillLabel: skillObj?.label || primarySkillSlug
  };

  const tabHtml = await renderTemplate(`modules/${MODULE_ID}/templates/sheet-tab.hbs`, templateData);
  const tabElement = $(`<div class="tab alignment-tracker" data-group="primary" data-tab="alignment-tracker">${tabHtml}</div>`);
  content.append(tabElement);

  // 4. Evento del botón de tirada de Divine Skill
  tabElement.find(".roll-divine-skill-btn").click(async () => {
    if (!skillObj) {
      ui.notifications.warn("Tu deidad no tiene una Divine Skill configurada.");
      return;
    }

    const dcValue = game.settings.get(MODULE_ID, "divineRollDC");
    const roll = await skillObj.roll({
      dc: { value: dcValue },
      skipDialog: false
    });

    if (!roll) return;

    const degree = roll.options?.degreeOfSuccess;
    let outcomeTitle = "";
    let outcomeText = "";
    let outcomeClass = "";

    if (degree === 3) {
      outcomeTitle = "Éxito Crítico";
      outcomeText = `<strong>${deity.name}</strong> se manifiesta ante ti y pueden entablar conversación.`;
      outcomeClass = "crit-success";
    } else if (degree === 2) {
      outcomeTitle = "Éxito";
      outcomeText = `<strong>${deity.name}</strong> te escucha.`;
      outcomeClass = "success";
    } else if (degree === 1) {
      outcomeTitle = "Fallo";
      outcomeText = "No hay cambios.";
      outcomeClass = "failure";
    } else {
      outcomeTitle = "Fallo Crítico";
      outcomeText = `Sientes una desconexión con <strong>${deity.name}</strong>. Para hablar con ella nuevamente debes hacer una ofrenda/sacrificio o aportar en algún templo.`;
      outcomeClass = "crit-failure";
    }

    ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `
        <div class="pf2e-divine-outcome ${outcomeClass}">
          <h4>Comunión Divina: ${outcomeTitle}</h4>
          <p>${outcomeText}</p>
        </div>
      `
    });
  });
});
