"""Builds docs/releases/forum-main-post.bbcode: the main forum post, with every version's changes in drop-downs.

  python scripts/docs/forum-post.py            writes the post, and CHANGELOG.md from docs/releases/v*.md

Edit the parts in docs/releases/forum/ (intro.bbcode, log-new.txt, log-old.txt), never the result.
"""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parents[2]
REL = ROOT / 'docs' / 'releases'
PARTS = REL / 'forum'


def versions(text):
    """'## 0.1.0: title' headings with '- ' lines under them, as (version, title, bbcode)."""
    for block in re.split(r'^## ', text, flags=re.M)[1:]:
        head, _, body = block.partition('\n')
        version, _, title = head.partition(': ')
        out, inside = [], False
        for line in body.strip().split('\n'):
            item = line.startswith('- ')
            if item and not inside: out.append('[LIST]')
            if not item and inside: out.append('[/LIST]')
            inside = item
            out.append('[*]' + line[2:] if item else line)
        if inside: out.append('[/LIST]')
        yield version, title, '\n'.join(out)


def middle():
    """0.16 to 0.19.9, already written for the forum."""
    text = (REL / 'forum-changelog-0.16-to-0.19.bbcode').read_text('utf8')
    for part in re.split(r'^\[SIZE=5\]\[B\]', text, flags=re.M)[1:]:
        version, rest = re.match(r'([\d.]+)\[/B\]\[/SIZE\](.*)', part, re.S).groups()
        head, _, body = rest.partition('\n')
        yield version, head.strip(' —') or 'any number of axles, and fuel', body.strip().replace(' — ', ': ')


def spoiler(v, title, body):
    return f'[SPOILER="{v}: {title}"]\n{body}\n[/SPOILER]'


log = [*versions((PARTS / 'log-new.txt').read_text('utf8')), *middle(), *versions((PARTS / 'log-old.txt').read_text('utf8'))]
post = (PARTS / 'intro.bbcode').read_text('utf8').replace('@@LOG@@', '\n'.join(spoiler(*v) for v in log))
(REL / 'forum-main-post.bbcode').write_text(post, 'utf8', newline='\n')

key = lambda p: tuple(int(n) for n in re.findall(r'\d+', p.stem))
notes = sorted((p for p in REL.glob('v*.md') if 'test' not in p.stem), key=key, reverse=True)
changes = '\n'.join(re.sub(r'^(#+) ', r'#\1 ', re.sub(r'\n## Downloads\n.*?(?=\n## |\nProjects |\Z)', '\n', p.read_text('utf8'), flags=re.S).replace('# JBeam Forge ', '# ', 1), flags=re.M).strip() + '\n' for p in notes)
(ROOT / 'CHANGELOG.md').write_text('# Change log\n\nEvery version of JBeam Forge, newest first. Made from `docs/releases/` by `scripts/docs/forum-post.py`.\n\n' + changes, 'utf8', newline='\n')
missing = [p.stem[1:] for p in notes if p.stem[1:] not in [v for v, *_ in log]]
print(f'{len(log)} versions, {len(post)} characters; not in the post: {missing or "none"}')
for tag in ('SPOILER', 'LIST', 'B', 'URL', 'IMG', 'SIZE'):
    assert len(re.findall(rf'\[{tag}[\]=]', post)) == post.count(f'[/{tag}]'), f'{tag} tags do not match'
