# if it goes in the chrome web store

You said no in ticket 0018, over the $5. Nothing here has been submitted. This is what to paste if you change your mind, in the order the form asks.

## before anything

1. **Use it for a day on your own claude and chatgpt.** No version of this has been read against the live pages.
2. **Pay Google $5, once.** It's per account. The account's email can't be changed later, and Google suggests one you don't use for anything else.
3. **Put the privacy policy below at an address.** The form needs a link. It's built already, at `music-to-my-ai.jass.gg/privacy` once the site ships.
4. **Decide about the question on first run**, see "what could get it refused".
5. **Take one screenshot at least.** See images.
6. `bun run package`, and upload `release/music-to-my-ai-2.0.0.zip`.

## store listing

**name**, from the manifest

```
music to my ai
```

**summary**, from the manifest, 97 of 132 characters

```
your ai talks, this plays it. you can hear it think, hear it write code, and hear when it's done.
```

**description**

```
your ai talks, this plays it.

every piece of text that lands plays a note as it lands. there's no loop and no backing track. when it thinks, you hear it think. code sounds like code. when it's done the music comes home, and if it asked you something, it doesn't.

so you can go do something else and still know.

five ways to hear it: a felt piano, a nylon guitar, mallets, four clarinets, and a raga on one long string.

in the popup:
- on and off. alt+shift+m does it too, ⌥⇧M on a mac.
- volume.
- only when you're looking at something else.
- not on this site.
- play the last one again, or save it as a file.

if another tab makes a sound, it stops, and it stays out of a call in a tab. it can't hear a call in an app, or one where everyone's on mute while you talk, so there's the shortcut.

it knows claude and chatgpt best. gemini, deepseek, grok, perplexity, mistral, t3.chat and chatjimmy it reads by careful guess, so tell me if one goes quiet. tabs that were already open need a reload after you install it.

what it does with your chats: it reads the reply in your tab while it's being written, to know when to play. the words don't leave the tab. nothing leaves your computer. there's no account and no server, and the code's open if you'd rather check.

https://github.com/jassuwu/music-to-my-ai
```

**category** just for fun
**language** english
**homepage** `https://music-to-my-ai.jass.gg`
**support** `https://github.com/jassuwu/music-to-my-ai/issues`

## images

| what | size | have it? |
|---|---|---|
| icon | 128 x 128, drawn 96 with 16 clear all round | yes, `assets/store/icon-128.png` |
| screenshots, 1 to 5 | 1280 x 800 | no. You have to take them |
| small tile, optional | 440 x 280 | no |
| wide tile, optional | 1400 x 560 | yes, `assets/promo.png`, made by `lab/clip.ts --still` |

Screenshots worth taking, in this order. Use a new chat with nothing private in it, and close the sidebar.

1. claude in the middle of a reply, popup open beside it. This is the one people see in search.
2. The same in dark mode.
3. A reply that's writing code.

## privacy

**single purpose**

```
turns an ai chat's reply into music while it's being written, so you can hear what it's doing without watching it.
```

**why storage**

```
remembers what the popup is set to: on or off, volume, which sound, which sites to leave alone. it also holds the rhythm of the last reply in memory until the browser closes, so it can be played again. that's how long each piece was and when it came. no words.
```

**why offscreen**

```
plays the sound. a service worker can't, and a chat page can only play after a click. one hidden page also means three chats in three tabs play together. AUDIO_PLAYBACK is the only reason it uses.
```

**why these sites**

```
it has to see the reply arrive to play it, so it reads the text of the reply on nine ai chat sites, each named in full. it works out how long each piece is and what punctuation it ends on, there in the tab, and forgets the text. only the first couple of hundred letters of each reply stay, in that tab's memory until you close it, so it knows an old one when it sees it. it changes nothing on the page. every site can be switched off in the popup.
```

**remote code** no. Everything it runs is in the zip.

**what it collects.** Tick **website content**. I'd tick **personal communications** too, since a chat is one. Nothing is sent, but the store counts reading on your own computer as handling it, and wants it declared. The last listing file in this repo said to tick nothing, and that was wrong.

Then tick all three promises: not sold, not used for anything else, not for credit or lending. They're true.

**privacy policy**, to put at an address

```
music to my ai reads the replies on nine ai chat sites, in your browser, while they're being written. it does that to know what to play. the sites are claude.ai, chatgpt.com, gemini.google.com, chat.deepseek.com, grok.com, www.perplexity.ai, chat.mistral.ai, t3.chat and chatjimmy.ai.

the words stay in the tab. it remembers how each reply began, until you close that tab, so it doesn't play an old one twice. what the rest of the extension gets is how many letters, words and lines each piece had, when it came, what punctuation it ended on, whether it was a list, a table, code and so on, and a guess at whether it's asking you something. it's also told whether you're looking at that tab, and whether it's a private window.

it keeps your settings on your computer, until you remove it.

it keeps three more things in memory, until you close the browser. the rhythm of the last reply, so you can play it again: which site, how long each piece was and when it came, how it ended, whether you were asked something, and one of 256 numbers, so a chat sounds like itself when you come back to it. how many minutes it has played and when it last did, so it can get quieter. and when another tab last made a sound, so it can stay out of the way.

from a private window it keeps neither the rhythm nor the minutes. if you've let it into those, music in one makes it stop, the same as in any other tab. from a site you told it to leave alone it keeps nothing.

it sends nothing. there's no server, no account and no tracking. i can't see any of it, so i can't share it or sell it.

turn it off and it stops reading. it still notices when another tab makes a sound, in case you turn it back on in the middle of a call. remove it and everything it kept is gone.

it follows the chrome web store user data policy, including the limited use requirements.

questions: https://github.com/jassuwu/music-to-my-ai/issues
```

The website counts visits, where they came from and presses of the download link, with Vercel's analytics. The extension doesn't. If the policy sits on that site, a line saying so would be fair, and `site/privacy.html` has one.

## distribution

Free, public, all regions. It'll ask whether you're a trader, which is an EU rule. For a free toy you're probably not, but that's yours to answer. Pick **unlisted** if you want a link to hand people without being in search.

**test instructions**

```
open chatgpt.com, reload the page once after installing, and ask for a short list. you should hear music as the answer appears. the icon's popup shows what it's playing.
```

## what could get it refused

- **No question on first run.** The policy says that before handling user data it must say what it reads, in its own window rather than on the store page, and get a yes. Right now it's on from the moment it's installed. The fix is small: ship it switched off, with one sentence in the popup and the switch as the yes. I haven't built it, because it makes the download worse for everyone who gets the zip.
- **Reading chats at all.** Nine addresses is the kind of thing a person looks at. The reasons above are written for them.
- **A policy and a form that disagree.** If you change one, change the other.

## afterwards

Review takes days, sometimes longer for a new account. You then have 30 days to publish. Every upload needs a higher `version` in both `manifest.json` and `package.json`.

The store gives it a new id. Anyone who already has the zip version would have two, and hear both, so tell them to remove the old one.
