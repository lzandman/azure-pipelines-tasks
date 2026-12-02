import ma = require('azure-pipelines-task-lib/mock-answer');
import tmrm = require('azure-pipelines-task-lib/mock-run');
import path = require('path');
import fs = require('fs');

// Scenarios: linux, windowslinuxcontainers, windowscontainers, nodocker, multiline
const scenario: string = process.env['SWA_TEST_SCENARIO'] || 'linux';

const taskDir: string = path.join(__dirname, '..');
const taskPath: string = path.join(taskDir, 'index.js');
const envFilePath: string = path.join(taskDir, 'env.list');
const workingDirectory: string = path.join(__dirname, 'fakecwd');
const dockerPath: string = path.join('path', 'to', 'docker');

const dockerRun: string = [
    dockerPath,
    'run',
    '--env-file', envFilePath,
    '--pull=always',
    '-v', `${workingDirectory}:/working_dir`,
    'mcr.microsoft.com/appsvc/staticappsclient:stable',
    './bin/staticsites/StaticSitesClient', 'run'
].join(' ');
const dockerVersion: string = `${dockerPath} version --format {{.Server.Os}}`;

const tmr: tmrm.TaskMockRunner = new tmrm.TaskMockRunner(taskPath);

tmr.setInput('cwd', workingDirectory);
tmr.setInput('app_location', scenario === 'multiline' ? 'src\nother' : 'src');
tmr.setInput('output_location', 'dist');
tmr.setInput('azure_static_web_apps_api_token', 'fake-token');

const answers: ma.TaskLibAnswers = <ma.TaskLibAnswers>{
    which: scenario === 'nodocker' ? {} : { docker: dockerPath, [dockerPath]: dockerPath },
    checkPath: { [dockerPath]: true },
    exec: {
        [dockerRun]: { code: 0, stdout: 'StaticSitesClient ran' },
        [dockerVersion]: { code: 0, stdout: scenario === 'windowscontainers' ? 'windows' : 'linux' }
    }
};
tmr.setAnswers(answers);

// Log the env file the task writes so the test can inspect it before the task deletes it.
const fsClone = Object.assign({}, fs);
fsClone.promises = Object.assign({}, fs.promises, {
    writeFile: (file: string, data: string) => {
        console.log(`ENV_FILE_CONTENT_START\n${data}ENV_FILE_CONTENT_END`);
        return fs.promises.writeFile(file, data);
    }
});
tmr.registerMock('fs', fsClone);

Object.defineProperty(process, 'platform', {
    value: scenario === 'linux' ? 'linux' : 'win32'
});

// Exercise the Windows-only Docker server OS check even when the suite runs on another OS.
tmr.run();
