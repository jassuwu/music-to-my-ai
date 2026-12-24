import { siteFor } from "../sites";
import { start } from "./page";

const site = siteFor(location.hostname);
if (site) start(site);
