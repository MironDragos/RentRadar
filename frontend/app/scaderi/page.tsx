import { redirect } from "next/navigation";
import { localize } from "../lib/i18n";
import { getLang } from "../lib/i18n/server";

/** Price drops are now a tab of Oferte. */
export default async function DropsRedirect() {
  redirect(localize(await getLang(), "/oferte?mod=ieftinite"));
}
