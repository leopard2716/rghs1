import base64
import json
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import requests

import application


class ApplicationTests(unittest.TestCase):
    def test_application_prompt_and_page_questions_use_separate_message_roles(self):
        with patch('application.complete', return_value=json.dumps({
            'answers': [{'id': 'a', 'answer': 'Yes'}, {'id': 'unknown', 'answer': 'ignore'}]
        })) as complete:
            result = application.answer_questions({
                'prompt': 'My verified candidate facts',
                'questions': [
                    {'id': 'a', 'question': 'Are you authorized?', 'options': ['Yes', 'No']},
                    {'id': 'b', 'question': 'When can you start?'},
                ],
            })
        self.assertEqual(result['answers'], [
            {'id': 'a', 'answer': 'Yes'}, {'id': 'b', 'answer': None},
        ])
        instructions, messages = complete.call_args.args
        self.assertEqual(instructions, 'My verified candidate facts')
        self.assertEqual(messages[0]['role'], 'user')
        self.assertEqual(json.loads(messages[0]['content'])[0]['options'], ['Yes', 'No'])

    def test_chat_attaches_screenshot_and_document_as_user_content(self):
        data = base64.b64encode(b'fixture').decode()
        with patch('application.complete', return_value='Draft response') as complete:
            result = application.chat({
                'prompt': 'Custom prompt',
                'messages': [{
                    'role': 'user', 'text': '', 'files': [
                        {'name': 'question.png', 'data': data},
                        {'name': 'details.docx', 'data': data},
                    ],
                }],
            })
        self.assertEqual(result, {'answer': 'Draft response'})
        instructions, messages = complete.call_args.args
        self.assertEqual(instructions, 'Custom prompt')
        self.assertEqual(messages[0]['role'], 'user')
        image, document = messages[0]['content']
        self.assertEqual(image['image_url'], 'data:image/png;base64,' + data)
        self.assertEqual(document['filename'], 'details.docx')
        self.assertEqual(document['type'], 'input_file')

    def test_chat_and_answers_run_concurrently_outside_resume_queue(self):
        import server

        http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        listener = threading.Thread(target=http.serve_forever, daemon=True)
        both_requests = threading.Barrier(2)

        def complete(_prompt, _messages, **options):
            both_requests.wait(timeout=3)
            return '{"answers":[{"id":"a","answer":"Yes"}]}' if 'text' in options else 'Chat result'

        def send(path, payload):
            return requests.post(
                f'http://127.0.0.1:{http.server_port}/api/application/{path}',
                headers={'Authorization': 'Bearer ' + server.TOKEN}, json=payload, timeout=5,
            )

        listener.start()
        try:
            with patch.object(server, 'PORT', http.server_port), patch('application.complete', complete),                     patch.object(server, 'enqueue') as enqueue, ThreadPoolExecutor(2) as pool:
                answers = pool.submit(send, 'answers', {
                    'prompt': 'My instructions', 'questions': [{'id': 'a', 'question': 'Available?'}],
                })
                chat = pool.submit(send, 'chat', {
                    'messages': [{'role': 'user', 'text': 'Help with a question'}],
                })
                self.assertEqual(answers.result().json()['answers'][0]['answer'], 'Yes')
                self.assertEqual(chat.result().json()['answer'], 'Chat result')
                enqueue.assert_not_called()
        finally:
            http.shutdown()
            http.server_close()
            listener.join()
