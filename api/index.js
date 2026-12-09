import { createExpressApp } from '../server/app.js';

const app = createExpressApp();

export default function handler(req, res) {
  return app(req, res);
}
