import type { EdgeArrowhead } from "../../types";

export type EdgeEndpoint = "from" | "to";

export const EDGE_ARROWHEAD_OPTIONS: Array<{ label: string; value: EdgeArrowhead }> = [
  { label: "None", value: "none" },
  { label: "Arrow", value: "arrow" },
  { label: "Triangle", value: "triangle" },
  { label: "Triangle (outlined)", value: "triangle-outline" }
];

export interface ArrowheadPickerOptions {
  buttonClass: string;
  root: HTMLElement | null;
  onSelect: (arrowhead: EdgeArrowhead) => void;
  registerEvent: (element: HTMLElement, type: keyof HTMLElementEventMap, listener: (event: Event) => void) => void;
}

export function renderArrowheadPicker(
  parent: HTMLElement,
  endpoint: EdgeEndpoint,
  activeValue: EdgeArrowhead | null,
  options: ArrowheadPickerOptions
): void {
  let currentValue = activeValue;
  const picker = parent.createDiv({ cls: "whiteboard-arrowhead-picker" });
  const button = picker.createEl("button", {
    cls: options.buttonClass,
    attr: {
      type: "button",
      "aria-haspopup": "true",
      "aria-label": endpoint === "from" ? "Start arrowhead" : "End arrowhead"
    }
  });
  const syncButton = (): void => {
    button.empty();
    button.toggleClass("is-active", currentValue !== null && currentValue !== "none");
    button.toggleClass("is-mixed", currentValue === null);
    renderArrowheadSample(button, endpoint, currentValue ?? "arrow");
  };
  syncButton();

  const popover = picker.createDiv({ cls: "whiteboard-arrowhead-popover" });
  const optionButtons: Array<{ button: HTMLButtonElement; value: EdgeArrowhead }> = [];
  for (const option of EDGE_ARROWHEAD_OPTIONS) {
    const optionButton = popover.createEl("button", {
      cls: "whiteboard-arrowhead-option",
      attr: {
        type: "button",
        "aria-label": option.label
      }
    });
    optionButton.toggleClass("is-active", currentValue === option.value);
    optionButtons.push({ button: optionButton, value: option.value });
    renderArrowheadSample(optionButton, endpoint, option.value);
    let selectedOnPointerDown = false;
    const selectOption = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
      picker.removeClass("is-open");
      closeArrowheadPickers(options.root ?? parent);
      currentValue = option.value;
      syncButton();
      for (const item of optionButtons) {
        item.button.toggleClass("is-active", item.value === currentValue);
      }
      options.onSelect(option.value);
    };
    options.registerEvent(optionButton, "pointerdown", (event) => {
      selectedOnPointerDown = true;
      selectOption(event);
    });
    options.registerEvent(optionButton, "click", (event) => {
      if (selectedOnPointerDown) {
        selectedOnPointerDown = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      selectOption(event);
    });
  }

  options.registerEvent(button, "click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const shouldOpen = !picker.classList.contains("is-open");
    closeArrowheadPickers(options.root ?? parent, picker);
    picker.toggleClass("is-open", shouldOpen);
  });
  options.registerEvent(picker, "pointerdown", (event) => {
    event.stopPropagation();
  });
  options.registerEvent(picker, "contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
}

export function renderArrowheadSample(parent: HTMLElement, endpoint: EdgeEndpoint, arrowhead: EdgeArrowhead): void {
  const sample = parent.createSpan({
    cls: "whiteboard-arrowhead-sample",
    attr: {
      "data-arrowhead": arrowhead,
      "data-endpoint": endpoint
    }
  });
  const svg = createSvgElement(sample, "svg");
  svg.setAttr("viewBox", "0 0 24 16");
  svg.setAttr("aria-hidden", "true");
  sample.appendChild(svg);

  const geometry =
    endpoint === "from"
      ? { lineStart: 20, lineEnd: 8, headTip: 4, headBack: 10, xMark: 5 }
      : { lineStart: 4, lineEnd: 16, headTip: 20, headBack: 14, xMark: 19 };
  const line = createSvgElement(sample, "line");
  line.setAttr("x1", String(geometry.lineStart));
  line.setAttr("y1", "8");
  line.setAttr("x2", String(geometry.lineEnd));
  line.setAttr("y2", "8");
  line.addClass("whiteboard-arrowhead-sample-line");
  svg.appendChild(line);

  if (arrowhead === "none") {
    const slashA = createSvgElement(sample, "line");
    slashA.setAttr("x1", String(geometry.xMark - 3));
    slashA.setAttr("y1", "5");
    slashA.setAttr("x2", String(geometry.xMark + 3));
    slashA.setAttr("y2", "11");
    slashA.addClass("whiteboard-arrowhead-sample-mark");
    svg.appendChild(slashA);
    const slashB = createSvgElement(sample, "line");
    slashB.setAttr("x1", String(geometry.xMark - 3));
    slashB.setAttr("y1", "11");
    slashB.setAttr("x2", String(geometry.xMark + 3));
    slashB.setAttr("y2", "5");
    slashB.addClass("whiteboard-arrowhead-sample-mark");
    svg.appendChild(slashB);
    return;
  }

  if (arrowhead === "arrow") {
    const arrow = createSvgElement(sample, "polyline");
    arrow.setAttr("points", `${geometry.headBack},4 ${geometry.headTip},8 ${geometry.headBack},12`);
    arrow.addClass("whiteboard-arrowhead-sample-outline");
    svg.appendChild(arrow);
    return;
  }

  const triangle = createSvgElement(sample, "polygon");
  triangle.setAttr("points", `${geometry.headTip},8 ${geometry.headBack},3 ${geometry.headBack},13`);
  triangle.addClass(
    arrowhead === "triangle-outline"
      ? "whiteboard-arrowhead-sample-triangle-outline"
      : "whiteboard-arrowhead-sample-triangle-fill"
  );
  svg.appendChild(triangle);
}

export function closeArrowheadPickers(root: HTMLElement, except?: HTMLElement): void {
  root.querySelectorAll(".whiteboard-arrowhead-picker.is-open").forEach((picker) => {
    if (picker !== except) {
      picker.removeClass("is-open");
    }
  });
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(owner: HTMLElement, tag: K): SVGElementTagNameMap[K] {
  return owner.createSvg(tag);
}
