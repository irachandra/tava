import handler from 'vinext/server/fetch-handler';
import {runCron} from '../lib/server/runtime.mjs';

export default {
  ...handler,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    console.log(JSON.stringify({event: 'cron_start', cron: controller.cron}));
    ctx.waitUntil(runCron(env, controller.cron));
  },
};
