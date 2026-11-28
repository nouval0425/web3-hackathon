import {Modal} from "./Modal";
export function TelegramConfigModal({live,configured,close}:{live:boolean;configured:boolean;close:()=>void}){
  return <Modal title="Telegram configuration" close={close}><p>{live?(configured?"CFO notification settings are present on the gateway.":"Telegram notifications need server configuration."):"Telegram delivery is disabled in the local sandbox."}</p>
  <dl><dt>Webhook path</dt><dd><code>/api/webhooks/telegram</code></dd><dt>Server settings</dt><dd>Set the bot token, webhook secret, CFO chat ID and CFO user ID in the gateway environment. Register the HTTPS webhook with the matching secret.</dd></dl></Modal>;
}
