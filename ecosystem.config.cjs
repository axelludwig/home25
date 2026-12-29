const path = require('path');

const rootDir = __dirname;

module.exports = {
  apps: [
    {
      name: 'home25-api',
      cwd: path.join(rootDir, 'home25back'),
      script: 'index.js',
      env_production: {
        NODE_ENV: 'production',
        PORT: 3110, // 3000 est déjà pris sur zerveur
      },
    },
    {
      name: 'home25-ssr',
      cwd: path.join(rootDir, 'home25'),
      script: 'dist/home25/server/server.mjs',
      interpreter: 'node',
      env_production: {
        NODE_ENV: 'production',
        PORT: 4010,
      },
    },
  ],
};