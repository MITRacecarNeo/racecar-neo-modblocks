import categories from "../definitions/categories.json";
import controller from "../definitions/controller.json";
import display from "../definitions/display.json";
import drive from "../definitions/drive.json";
import events from "../definitions/events.json";
import helpers from "../definitions/helpers.json";
import images from "../definitions/images.json";
import lists from "../definitions/lists.json";
import logic from "../definitions/logic.json";
import math from "../definitions/math.json";
import modules from "../definitions/modules.json";
import sensors from "../definitions/sensors.json";
import text from "../definitions/text.json";
import variables from "../definitions/variables.json";
import { buildDefinitions } from "../generator/definitions";
import { BlockDefinition, CategoryDefinition } from "../generator/types";

export const CATEGORIES: CategoryDefinition[] = categories;
export const DEFINITIONS = buildDefinitions(
  [events, controller, drive, sensors, images, display, modules, logic, math, variables, lists, text].flat() as BlockDefinition[],
  helpers
);
