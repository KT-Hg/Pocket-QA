/**
 * views/index.js — every route of the dashboard and the view that draws it.
 * A view: (route, ctx) => { title, html, mount?(el) → cleanup | Promise, frame? }.
 */

import { overview } from './home.js';
import { scenarios, runs } from './scenarios.js';
import { schedules } from './schedules.js';
import { captures, editor, diff } from './captures.js';
import { highlights } from './highlights.js';
import { variables, exportCode, api, sql, db } from './tools.js';
import { settings, data } from './settings.js';

export const VIEWS = {
  overview, scenarios, runs, schedules, captures, editor, diff, highlights,
  variables, export: exportCode, api, sql, db, settings, data,
};
