"""Exercise the extension's directory handles using Chromium's private test filesystem."""
import os
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright


class WorkFolderTest(unittest.TestCase):
    def test_downloads(self):
        extension = Path(__file__).resolve().parents[1] / 'extension'
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
            page = browser.new_page()
            page.route('https://test.invalid/**', lambda route: route.fulfill(
                path=extension / route.request.url.split('/')[-1]))
            page.goto('https://test.invalid/folder.html')
            page.wait_for_function("typeof pdfFolder !== 'undefined'")
            page.evaluate("""async () => {
                const root = await navigator.storage.getDirectory();
                await pdfFolder.set(await root.getDirectoryHandle('Applications', {create:true}));
            }""")
            page.reload()
            result = page.evaluate("""async () => {
                const root = await pdfFolder.read();
                const parts = ['Noah','12-15-2026','ABC-Engineer','Custom Resume.pdf'];
                const save = text => pdfFolder.save(root, parts, new Blob(['%PDF-' + text]));
                const paths = await Promise.all([save('one'),save('one'),save('two')]);
                let folder = root;
                for (const name of parts.slice(0,3)) folder = await folder.getDirectoryHandle(name);
                const original = await (await folder.getFileHandle(parts[3])).getFile();
                parts[2] = '../outside';
                const rejected = await save('bad').then(()=>false,()=>true);
                await pdfFolder.set(null);
                return [paths,await original.text(),rejected,!await pdfFolder.read()];
            }""")
            browser.close()
        expected = r'Applications\Noah\12-15-2026\ABC-Engineer\Custom Resume'
        self.assertEqual(result, [[expected+'.pdf', expected+'.pdf', expected+' (2).pdf'],
                                  '%PDF-one', True, True])
