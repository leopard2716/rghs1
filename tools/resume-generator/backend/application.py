"""Immediate application Q&A and chat requests for the local side panel."""

import base64
import binascii
import json
import os
from pathlib import PurePath

import requests

FILE_TYPES = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.rtf': 'application/rtf',
}
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_REQUEST_BYTES = 15 * 1024 * 1024
ANSWER_FORMAT = {
    'type': 'json_schema',
    'name': 'application_answers',
    'strict': True,
    'schema': {
        'type': 'object',
        'additionalProperties': False,
        'properties': {
            'answers': {
                'type': 'array',
                'items': {
                    'type': 'object',
                    'additionalProperties': False,
                    'properties': {
                        'id': {'type': 'string'},
                        'answer': {'type': ['string', 'null']},
                    },
                    'required': ['id', 'answer'],
                },
            },
        },
        'required': ['answers'],
    },
}


def text(value, limit, label, *, allow_empty=False):
    if not isinstance(value, str) or len(value) > limit or (not value.strip() and not allow_empty):
        raise ValueError(f'{label} is missing or exceeds {limit:,} characters.')
    return value.strip()


def complete(instructions, messages, **options):
    mode = os.getenv('RGHS_AI_MODE', 'demo')
    if mode not in ('chatgpt', 'api'):
        raise RuntimeError('Start the local generator in ChatGPT or API mode to use Application.')
    model = os.getenv('OPENAI_MODEL')
    if not model:
        raise RuntimeError('The local generator has no AI model configured.')

    import chatgpt_auth
    body = {
        'model': model,
        'instructions': instructions,
        'input': messages,
        'store': False,
        'stream': True,
        **options,
    }
    try:
        bearer = chatgpt_auth.access_token() if mode == 'chatgpt' else os.getenv('OPENAI_API_KEY')
        if not bearer:
            raise RuntimeError('The selected AI provider is not connected.')
        result = chatgpt_auth.stream_response(body, bearer)
    except requests.RequestException as error:
        raise RuntimeError('Could not reach the AI provider. Try again.') from error
    if not result.strip():
        raise RuntimeError('The AI provider returned an empty answer.')
    return result


def answer_questions(payload):
    instructions = text(payload.get('prompt'), 24000, 'Application prompt')
    fields = payload.get('questions')
    if not isinstance(fields, list) or not 1 <= len(fields) <= 50:
        raise ValueError('Send 1–50 detected questions.')
    questions = {}
    for field in fields:
        if not isinstance(field, dict):
            raise ValueError('Invalid detected question.')
        field_id = text(field.get('id'), 100, 'Field ID')
        if field_id in questions:
            raise ValueError('Duplicate detected field.')
        question = {'id': field_id, 'question': text(field.get('question'), 1500, 'Question')}
        options = field.get('options')
        if options is not None:
            if not isinstance(options, list) or not 1 <= len(options) <= 100:
                raise ValueError('Invalid answer choices.')
            question['options'] = [text(option, 300, 'Answer choice') for option in options]
        questions[field_id] = question
    raw = complete(
        instructions,
        [{'role': 'user', 'content': json.dumps(list(questions.values()), ensure_ascii=False)}],
        text={'format': ANSWER_FORMAT},
        max_output_tokens=6000,
    )
    try:
        result = json.loads(raw)['answers']
        if not isinstance(result, list):
            raise TypeError()
        answers = {}
        for item in result:
            field_id, answer = item['id'], item['answer']
            if field_id in questions and field_id not in answers and isinstance(answer, str):
                answers[field_id] = answer.strip()[:10000]
    except (ValueError, KeyError, TypeError) as error:
        raise RuntimeError('The model returned invalid answers. Try again or use Chat.') from error
    return {'answers': [{'id': field_id, 'answer': answers.get(field_id)} for field_id in questions]}


def attachment_part(file):
    if not isinstance(file, dict):
        raise ValueError('Invalid attachment.')
    name = text(file.get('name'), 240, 'Attachment name')
    if '/' in name or '\\' in name:
        raise ValueError('Invalid attachment name.')
    mime = FILE_TYPES.get(PurePath(name).suffix.lower())
    if not mime:
        raise ValueError('Choose an image, PDF, TXT, Markdown, Word, or RTF file.')
    encoded = file.get('data')
    if not isinstance(encoded, str) or len(encoded) > (MAX_FILE_BYTES + 2) // 3 * 4:
        raise ValueError('Each attachment must be at most 5 MB.')
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as error:
        raise ValueError('Could not read the attachment.') from error
    if not raw or len(raw) > MAX_FILE_BYTES:
        raise ValueError('Attachments must be non-empty and at most 5 MB each.')
    data_url = f'data:{mime};base64,{encoded}'
    if mime.startswith('image/'):
        part = {'type': 'input_image', 'image_url': data_url, 'detail': 'auto'}
    else:
        part = {'type': 'input_file', 'filename': name, 'file_data': data_url}
    return part, len(raw)


def chat(payload):
    instructions = text(payload.get('prompt', ''), 24000, 'Application prompt', allow_empty=True)
    history = payload.get('messages')
    if not isinstance(history, list) or not 1 <= len(history) <= 19 or len(history) % 2 == 0:
        raise ValueError('Invalid chat history.')
    messages = []
    total = 0
    for index, turn in enumerate(history):
        role = 'user' if index % 2 == 0 else 'assistant'
        if not isinstance(turn, dict) or turn.get('role') != role:
            raise ValueError('Invalid chat message.')
        files = turn.get('files', [])
        if not isinstance(files, list) or len(files) > 3 or (role == 'assistant' and files):
            raise ValueError('Attach up to three files per message.')
        content = text(
            turn.get('text', ''), 30000 if role == 'assistant' else 14000,
            'Message', allow_empty=bool(files),
        )
        if role == 'assistant':
            messages.append({'role': role, 'content': content})
            continue
        parts = [{'type': 'input_text', 'text': content}] if content else []
        for file in files:
            part, count = attachment_part(file)
            total += count
            if total > MAX_ATTACHMENT_BYTES:
                raise ValueError('Chat attachments exceed 10 MB total. Start a new chat.')
            parts.append(part)
        messages.append({'role': role, 'content': parts})
    return {'answer': complete(instructions, messages, max_output_tokens=3000)}
