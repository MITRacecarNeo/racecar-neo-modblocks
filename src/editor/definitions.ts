import categories from "../definitions/categories.json";
import controller from "../definitions/controller.json";
import drive from "../definitions/drive.json";
import events from "../definitions/events.json";
import helpers from "../definitions/helpers.json";
import logic from "../definitions/logic.json";
import { buildDefinitions } from "../generator/definitions";
import { BlockDefinition, CategoryDefinition } from "../generator/types";

export const CATEGORIES: CategoryDefinition[] = categories;
export const DEFINITIONS = buildDefinitions([events, controller, drive, logic].flat() as BlockDefinition[], helpers);
