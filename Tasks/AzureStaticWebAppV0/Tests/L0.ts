import assert = require('assert');
import path = require('path');
import fs = require('fs');
import * as ttm from 'azure-pipelines-task-lib/mock-test';

describe('AzureStaticWebAppV0 L0 Suite', function () {
    this.timeout(parseInt(process.env.TASK_TEST_TIMEOUT) || 60000);

    const dockerPath: string = path.join('path', 'to', 'docker');
    const envFilePath: string = path.join(__dirname, '..', 'env.list');
    const dockerRun: string = [
        dockerPath,
        'run',
        '--env-file', envFilePath,
        '--pull=always',
        '-v', `${path.join(__dirname, 'fakecwd')}:/working_dir`,
        'mcr.microsoft.com/appsvc/staticappsclient:stable',
        './bin/staticsites/StaticSitesClient', 'run'
    ].join(' ');

    async function runScenario(scenario: string): Promise<ttm.MockTestRunner> {
        // MockTestRunner starts a separate task process, so pass the scenario through its inherited environment.
        process.env['SWA_TEST_SCENARIO'] = scenario;
        try {
            const tr: ttm.MockTestRunner = new ttm.MockTestRunner(path.join(__dirname, 'L0Runner.js'));
            await tr.runAsync();
            return tr;
        } finally {
            delete process.env['SWA_TEST_SCENARIO'];
        }
    }

    // `docker version` runs silently, so it isn't recorded in tr.cmdlines; detect it via the mock toolrunner's debug output.
    function checkedServerOs(tr: ttm.MockTestRunner): boolean {
        return tr.stdOutContained(`${dockerPath} arg: ${JSON.stringify(['version', '--format', '{{.Server.Os}}'])}`);
    }

    function getEnvFileLines(tr: ttm.MockTestRunner): string[] {
        // The task deletes env.list in its finally block; the runner captures its contents before cleanup.
        const match = /ENV_FILE_CONTENT_START\r?\n([\s\S]*?)ENV_FILE_CONTENT_END/.exec(tr.stdout);
        assert(match, 'env file content should have been written');
        return match[1].split(/\r?\n/);
    }

    function validate(tr: ttm.MockTestRunner, validator: () => void) {
        try {
            validator();
        } catch (error) {
            console.log('STDERR', tr.stderr);
            console.log('STDOUT', tr.stdout);
            throw error;
        }
    }

    function assertCommonInvariants(tr: ttm.MockTestRunner) {
        assert(!tr.stdOutContained(`key '"bash"'`), 'bash should never be looked up');
        assert(!tr.stdOutContained('Unable to delete env file'), 'should not warn about deleting the env file');
        assert(!fs.existsSync(envFilePath), 'env file should be removed');
    }

    it('runs docker directly on Linux without looking up bash', async () => {
        const tr = await runScenario('linux');

        validate(tr, () => {
            assert(tr.succeeded, 'task should have succeeded');
            assert(tr.ran(dockerRun), `should have run: ${dockerRun}`);
            assert(!checkedServerOs(tr), 'should not check the docker server OS on Linux');
            assert.strictEqual(tr.invokedToolCount, 1, 'should only invoke docker run');
            assertCommonInvariants(tr);

            const lines = getEnvFileLines(tr);
            assert(lines.includes('APP_LOCATION=src'), 'env file should contain APP_LOCATION');
            assert(lines.includes('OUTPUT_LOCATION=dist'), 'env file should contain OUTPUT_LOCATION');
            assert(lines.includes('DEPLOYMENT_TOKEN=fake-token'), 'env file should contain DEPLOYMENT_TOKEN');
            assert(lines.includes('REPOSITORY_BASE=/working_dir'), 'env file should contain REPOSITORY_BASE');
            ['SWA_WORKING_DIR', 'SWA_WORKSPACE_DIR', 'SWA_DEPLOYMENT_CLIENT'].forEach(name =>
                assert(!lines.some(l => l.startsWith(`${name}=`)), `env file should not contain ${name}`));
        });
    });

    it('runs docker on Windows when the daemon uses Linux containers', async () => {
        const tr = await runScenario('windowslinuxcontainers');

        validate(tr, () => {
            assert(tr.succeeded, 'task should have succeeded');
            assert(checkedServerOs(tr), 'should check the docker server OS on Windows');
            assert(tr.ran(dockerRun), `should have run: ${dockerRun}`);
            assertCommonInvariants(tr);
        });
    });

    it('fails on Windows when the daemon uses Windows containers', async () => {
        const tr = await runScenario('windowscontainers');

        validate(tr, () => {
            assert(tr.failed, 'task should have failed');
            assert(checkedServerOs(tr), 'should check the docker server OS on Windows');
            assert(!tr.ran(dockerRun), 'should not run the deployment container');
            assert(tr.createdErrorIssue('Error: loc_mock_DockerNotLinuxContainers windows mcr.microsoft.com/appsvc/staticappsclient:stable'),
                'should report DockerNotLinuxContainers');
            assertCommonInvariants(tr);
        });
    });

    it('fails with a clear error when docker is not installed', async () => {
        const tr = await runScenario('nodocker');

        validate(tr, () => {
            assert(tr.failed, 'task should have failed');
            assert.strictEqual(tr.invokedToolCount, 0, 'should not invoke any tool');
            assert(tr.createdErrorIssue('Error: loc_mock_DockerNotFound mcr.microsoft.com/appsvc/staticappsclient:stable'),
                'should report DockerNotFound');
            assertCommonInvariants(tr);
        });
    });

    it('fails when an input is a multiline string', async () => {
        const tr = await runScenario('multiline');

        validate(tr, () => {
            assert(tr.failed, 'task should have failed');
            assert.strictEqual(tr.invokedToolCount, 0, 'should not invoke any tool');
            assert(tr.createdErrorIssue('Input app_location is a multiline string and cannot be added to the build environment.'),
                'should report the multiline input');
            assertCommonInvariants(tr);
        });
    });
});
