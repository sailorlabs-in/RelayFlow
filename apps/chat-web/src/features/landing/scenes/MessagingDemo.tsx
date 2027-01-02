'use client';

import React, { useEffect, useRef, useState } from 'react';

import { IconHash, IconSend, IconX } from '@/components/Icons';
import { gsap, prefersReducedMotion } from '@/components/motion/gsap';

import { useScene } from '../hooks/useScene';
import { Avatar, Bubble, TypingDots } from '../parts/ChatParts';

/** The app's default quick reactions (useHotReactions). */
const FAVOURITES = [
  { emoji: '👍', name: 'thumbs up', count: 2 },
  { emoji: '❤️', name: 'heart', count: 1 },
  { emoji: '😂', name: 'laughing', count: 0 },
  { emoji: '😮', name: 'surprised', count: 0 },
  { emoji: '🔥', name: 'fire', count: 3 },
];

const CODE = `# Saturday
- Doors open at 6:30
- Nina has the keys
- **Bring** a folding chair`;

const REPLIES = ['Love it', 'Good plan', 'Ha, same here', 'Count me in'];

const ONLY_EMOJI = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u;
const isOnlyEmoji = (text: string): boolean =>
  ONLY_EMOJI.test(text) && !/^[\d#*\s]+$/.test(text) && [...text].length <= 8;

function Note({
  title,
  side = 'left',
  children,
}: {
  title: string;
  side?: 'left' | 'right';
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="lp-note" data-side={side}>
      <h3 className="lp-note-title">{title}</h3>
      <p>{children}</p>
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CodeBlock(): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => setCopied(await copyText(CODE));

  return (
    <div className="ml-auto flex w-full max-w-88 flex-col items-end">
      <div aria-hidden className="w-fit max-w-full">
        <span className="lp-quote mb-1 block">
          <span className="block font-semibold text-(--lp-ink)">Leo</span>
          <span className="block text-theme-muted">
            Where are the notes for Saturday?
          </span>
        </span>
      </div>
      <div className="lp-code w-full">
        <div className="lp-rule flex items-center justify-between gap-2 border-b py-0.5 pr-1 pl-3.5">
          <span className="text-[0.8125rem] font-semibold">markdown</span>
          <span className="flex">
            <button
              type="button"
              className="lp-nav-link cursor-pointer border-0 bg-transparent px-2.5! text-[0.8125rem]!"
              onClick={() => dialogRef.current?.showModal()}
            >
              Open
            </button>
            <button
              type="button"
              className="lp-nav-link cursor-pointer border-0 bg-transparent px-2.5! text-[0.8125rem]!"
              onClick={copy}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </span>
        </div>
        <pre tabIndex={0} role="group" aria-label="Example code block">
          <code>{CODE}</code>
        </pre>
      </div>

      <dialog
        ref={dialogRef}
        className="lp-dialog"
        aria-label="Code block, full size"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            event.currentTarget.close();
          }
        }}
      >
        <div className="lp-rule flex items-center justify-between border-b py-2 pr-2 pl-5">
          <span className="font-semibold">markdown code block</span>
          <button
            type="button"
            aria-label="Close"
            className="lp-icon-btn"
            onClick={() => dialogRef.current?.close()}
          >
            <IconX size={18} />
          </button>
        </div>
        <pre className="m-0 overflow-x-auto p-5 text-[1rem] leading-relaxed">
          <code>{CODE}</code>
        </pre>
      </dialog>
    </div>
  );
}

function ReactionBar(): React.JSX.Element {
  const [mine, setMine] = useState<string[]>([]);

  const toggle = (emoji: string, button: HTMLElement) => {
    const isAdding = !mine.includes(emoji);
    setMine(
      isAdding ? [...mine, emoji] : mine.filter((item) => item !== emoji),
    );
    if (isAdding && !prefersReducedMotion()) {
      gsap.fromTo(
        button.querySelector('.lp-reaction-emoji'),
        { scale: 0.4, rotate: -18 },
        {
          scale: 1,
          rotate: 0,
          duration: 0.6,
          ease: 'back.out(3)',
          clearProps: 'transform',
        },
      );
    }
  };

  return (
    <div
      role="group"
      aria-label="React to Nina's message"
      className="mt-2 flex flex-wrap gap-1 sm:gap-1.5 sm:pl-10.5"
    >
      {FAVOURITES.map(({ emoji, name, count }) => {
        const isMine = mine.includes(emoji);
        const total = count + (isMine ? 1 : 0);
        return (
          <button
            key={emoji}
            type="button"
            className="lp-reaction"
            aria-pressed={isMine}
            aria-label={`${name}, ${total}`}
            onClick={(event) => toggle(emoji, event.currentTarget)}
          >
            <span aria-hidden className="lp-reaction-emoji inline-block">
              {emoji}
            </span>
            {total > 0 && <span aria-hidden>{total}</span>}
          </button>
        );
      })}
    </div>
  );
}

interface Exchange {
  id: number;
  text: string;
  /** Empty while "Nina" is typing. */
  reply: string;
}

/** The composer and the last thing typed into it. It lives in memory only. */
function Composer(): React.JSX.Element {
  const [draft, setDraft] = useState('');
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const isWaiting = exchange !== null && !exchange.reply;
  useEffect(() => {
    if (!isWaiting) {
      return;
    }
    const timer = setTimeout(
      () =>
        setExchange(
          (current) =>
            current && {
              ...current,
              reply: REPLIES[current.id % REPLIES.length],
            },
        ),
      1500,
    );
    return () => clearTimeout(timer);
  }, [isWaiting, exchange?.id]);

  const exchangeId = exchange?.id;
  useEffect(() => {
    const message = stageRef.current?.querySelector('[data-sent]');
    if (exchangeId === undefined || !message || prefersReducedMotion()) {
      return;
    }
    const isEmoji = message.hasAttribute('data-emoji');
    const tween = gsap.fromTo(
      message,
      isEmoji
        ? { scale: 0.3, rotate: -14, opacity: 0 }
        : { y: 18, scale: 0.96, opacity: 0 },
      {
        y: 0,
        scale: 1,
        rotate: 0,
        opacity: 1,
        duration: isEmoji ? 0.9 : 0.4,
        ease: isEmoji ? 'elastic.out(1, 0.45)' : 'power3.out',
        clearProps: 'transform,opacity',
      },
    );
    return () => {
      tween.kill();
    };
  }, [exchangeId]);

  const send = (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text) {
      setExchange({ id: (exchange?.id ?? -1) + 1, text, reply: '' });
      setDraft('');
    }
  };

  return (
    <>
      <div
        ref={stageRef}
        role="log"
        aria-label="Your example messages"
        className="flex h-38 flex-col justify-end gap-2.5 overflow-hidden"
      >
        {!exchange && (
          <Bubble out>Write something below and it lands here</Bubble>
        )}
        {exchange &&
          (isOnlyEmoji(exchange.text) ? (
            <div
              key={exchange.id}
              data-sent
              data-emoji
              className="ml-auto text-[3.25rem] leading-none"
            >
              {exchange.text}
            </div>
          ) : (
            <div key={exchange.id} data-sent>
              <Bubble out>
                <span className="line-clamp-2">{exchange.text}</span>
              </Bubble>
            </div>
          ))}
        <div className="flex items-end gap-2.5">
          <span aria-hidden>
            <Avatar name="Nina" size="2rem" />
          </span>
          {exchange?.reply ? (
            <div className="lp-bubble lp-bubble-in">
              <span className="sr-only">Nina: </span>
              {exchange.reply}
            </div>
          ) : (
            <span aria-hidden>
              <TypingDots isActive={isWaiting} />
            </span>
          )}
        </div>
      </div>

      <form onSubmit={send} className="mt-4 flex gap-2">
        <label htmlFor="landing-composer" className="sr-only">
          Try a message. Nothing you type is sent or saved.
        </label>
        <input
          id="landing-composer"
          className="lp-field"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Try a message"
          maxLength={120}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button
          type="submit"
          aria-label="Send to the example chat"
          className="lp-btn lp-btn-main w-12 shrink-0 p-0! min-h-11.5!"
        >
          <IconSend />
        </button>
      </form>
      <p className="lp-text mt-2 text-[0.875rem]">
        Just for show: nothing you type here is sent or saved.
      </p>
    </>
  );
}

/**
 * One group chat with its features named in the margins. On phones each
 * caption sits above its message instead.
 */
export function MessagingDemo(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useScene(rootRef, (timeline, root) => {
    const find = gsap.utils.selector(root);
    timeline
      .from(find('[data-message]'), {
        y: 22,
        opacity: 0,
        duration: 0.55,
        stagger: 0.16,
      })
      .fromTo(
        find('[data-edit="old"]'),
        { opacity: 1 },
        { opacity: 0, duration: 0.2 },
        '+=0.1',
      )
      .from(find('[data-edit="new"]'), { opacity: 0, duration: 0.2 }, '<')
      .from(find('[data-edited]'), { opacity: 0, duration: 0.3 }, '<')
      .from(
        find('.lp-reaction'),
        { scale: 0, duration: 0.45, stagger: 0.06, ease: 'back.out(2.2)' },
        '<0.1',
      )
      .to(find('.lp-typing i'), {
        keyframes: { y: [0, -4, 0], opacity: [0.5, 1, 0.5] },
        duration: 0.9,
        ease: 'sine.inOut',
        stagger: 0.15,
        repeat: 2,
      })
      .set(find('.lp-typing i'), { clearProps: 'transform,opacity' });
  });

  return (
    <div ref={rootRef} className="lp-annotated">
      <div aria-hidden className="lp-window lp-annotated-window" />

      <div className="lp-annotated-bar">
        <div
          aria-hidden
          className="lp-rule flex items-center gap-2 border-b py-4 font-semibold"
        >
          <span className="text-theme-muted">
            <IconHash />
          </span>
          saturday
        </div>
      </div>

      <div className="lp-annotated-row">
        <Note title="Reply to one message">
          Your answer carries the question with it, so nobody gets lost.
        </Note>
        <div className="lp-demo" data-message aria-hidden>
          <Bubble name="Leo">Where are the notes for Saturday?</Bubble>
        </div>
      </div>

      <div className="lp-annotated-row">
        <Note title="Write in Markdown" side="right">
          Lists, bold and code all work. Open a code block full size, or copy it
          in one tap.
        </Note>
        <div className="lp-demo" data-message>
          <CodeBlock />
        </div>
      </div>

      <div className="lp-annotated-row">
        <Note title="Mention someone">
          Type @ and a name to get their attention.
        </Note>
        <div className="lp-demo" data-message aria-hidden>
          <Bubble name="Ada">
            <span className="lp-mention">@Sam</span> can you bring the speaker?
          </Bubble>
        </div>
      </div>

      <div className="lp-annotated-row">
        <Note title="Edit or delete" side="right">
          Fix a message after you&apos;ve sent it, or take it back.
        </Note>
        <div className="lp-demo" data-message aria-hidden>
          <Bubble out edited>
            Sure, I&apos;ll be there at{' '}
            <span className="lp-stack">
              <span data-edit="old" className="opacity-0">
                6:00
              </span>
              <span data-edit="new">6:30</span>
            </span>
          </Bubble>
        </div>
      </div>

      <div className="lp-annotated-row">
        <Note title="Share photos and videos">Up to 20 MB each.</Note>
        <div className="lp-demo" data-message aria-hidden>
          <div className="flex items-start gap-2.5">
            <Avatar name="Nina" size="2rem" />
            <div className="min-w-0 flex-1">
              <span className="mb-1 ml-1 block text-[0.75rem] font-bold text-(--lp-ink)">
                Nina
              </span>
              <div className="lp-photo aspect-[16/10] w-full max-w-80">
                <i />
                <i />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="lp-annotated-row">
        <Note title="React in one tap" side="right">
          Keep five favourite emoji close by. Send one on its own and it comes
          to life.
        </Note>
        <div className="lp-demo" data-message>
          <div aria-hidden>
            <Bubble name="Nina">This is the view from the roof!</Bubble>
          </div>
          <ReactionBar />
        </div>
      </div>

      <div className="lp-annotated-row pb-6">
        <Note title="Know it got there">
          See when someone is typing. In direct messages, a second tick means
          they&apos;ve read it.
        </Note>
        <div className="lp-demo">
          <Composer />
        </div>
      </div>
    </div>
  );
}
