---
title: The Zombie Portal
date: 2026-11-20
summary: The Zombie Portal is officially open. Take your Zombies On Base fully onchain, for free: same art, same name, every pixel inside a contract on Base.
cover: cover.jpg
cover_alt: The Zombie Portal: a zombie hand reaching up toward a glowing portal over dark mountains
tags: Zombies On Base, Zombie Portal, Launch
x: https://x.com/EdOnChain/status/2123758766604578949
---

Today the Zombie Portal opens on [edonchain.art](https://edonchain.art).

Zombies On Base has 999 Zombies plus 118 artifacts. Until now, their art lived behind a link: the token pointed to an image file stored on Arweave.

The portal fixes that, one Zombie at a time, without changing a single pixel.

## What the portal does?

You send your Zombie through. In one transaction:

1. **Your old token is burned.**
2. **The exact same art and traits are written into a contract on Base.**
3. **A new token is minted to you,** numbered #1,000,000 plus the old number. Zombie #676 becomes **#1,000,676.**

![How the Zombie Portal works](how-the-portal-works.mp4)

Same Zombie. Same name. Same traits. The only thing that changes is where it lives: not behind a link anymore, but inside the chain itself. As long as Base exists, so does your Zombie.

Going through clean is free; you only pay Base gas, usually a few cents.

## Why fully onchain matters?

An image behind a link depends on that link. Storage networks like Arweave are built to last, but the token still only holds an address, and something outside the chain has to answer it.

A fully onchain Zombie is different. Its pixels are stored in contract storage on Base, and the image is built by a contract whenever anyone asks for it. Wallets, marketplaces, other contracts, anyone in the future can read it straight from the chain. There is no file to lose and no server to keep paying for.

![OnChainChecker rating Zombie #1,000,003 5/5, fully on-chain](onchainchecker.png "[https://onchainchecker.xyz/collection/base/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b/1000003](https://onchainchecker.xyz/collection/base/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b/1000003)")

## How it works?

This took a lot of small pieces. Here is every one of them.

**1. Turning images into pixels**

Every original Zombie image was converted back into its exact pixel grid: 65×65 for the Zombies and 64×64 for the Punks and other artifacts. Each image became a small color palette plus a list of horizontal runs. That's the most compact way to store pixel art.

![Turning images into pixels](step1-pixels.mp4 "Turning images into pixels")

**2. A fingerprint nobody can fake**

Before launch, the art and traits of all 1,117 Zombies were hashed into a single fingerprint, a Merkle root, and that root is locked inside the portal contract.

When you go through the portal, your Zombie's art and traits travel with your transaction, and the contract checks them against the fingerprint. If a single byte is different, it rejects the whole thing. So the art that ends up onchain is the original art. Nobody, including me, can sneak in something else.

![A fingerprint nobody can fake](step2-fingerprint.mp4 "A fingerprint nobody can fake")

**3. Storing the pixels on Base**

The art is stored with a technique called SSTORE2: the bytes are written as the code of a tiny contract that can never run. It's the cheapest way to keep a lot of data on an EVM chain, and once written, it can never be changed. Big animated pieces are split across up to three of these stores.

![Storing the pixels on Base](step3-storage.mp4 "Storing the pixels on Base")

**4. Drawing the image, live**

A second contract, the renderer, rebuilds your Zombie's SVG every time someone looks at it. Each stored run becomes one pixel-perfect rectangle, and animated Zombies get their frames back as a loop. The hot paths are written in assembly, so even the heaviest Zombie renders in a single read.

The renderer also returns the metadata: name, description and traits, all from onchain data.

![Drawing the image, live](step4-renderer.mp4 "Drawing the image, live")

**5. Cleaning up the traits**

Since every Zombie was getting rewritten anyway, I used the moment to fix the collection's old trait spelling:

- every trait starts with a capital letter;
- duplicates spelled two ways became one (**gold chain** and **Gold Chain** → **Gold Chain**)
- typos are fixed (**Earing** → **Earring**, **mustach** → **Mustache**)
- every Zombie now says **Animated: Yes** or **Animated: No**
- Zombie Punks got **Background: Not For Sale**.

Nothing about how any Zombie looks changed.

![Cleaning up the traits](step5-traits.mp4 "Cleaning up the traits")

## The Portal Lab: come out glitched

Going through clean is free. If you want your Zombie to come out different, the Portal Lab lets you mix a glitch from eight effects: *Block Corruption*, *Pixel Sort*, *Smear*, *Scan Tear*, *RGB Split*, *Ghost Signal*, *Line Dropout* and *Corrupt Band*. Each effect has a strength from 0 to 100, and you can reroll the placement until it feels right.

- **Glitched: 0.0006 ETH.** On a static Zombie, the glitch is baked into its pixels.
- **Animated: 0.0025 ETH (the original Zombie mint price).** Adding animation is like minting a new Zombie. Scan Tear, RGB Split, Ghost Signal, Line Dropout and Corrupt Band play as animation, at a speed from 1 (rare twitch) to 10 (frantic).

The glitch is applied when the image is drawn, so **your original pixels are never lost**. Your Zombie gets one new trait, **Glitch: Yes,** and the exact recipe (every strength, the speed and the placement) is written into its description. The preview in the Lab is drawn by the same code the contract runs, so what you see is exactly what you get. Your mix is locked forever.

![Zombies fully onchain created with The Zombie Portal.](through-the-portal-3x3.mp4 "Zombies fully onchain created with The Zombie Portal.")

## Built to be trusted

- **No upgrades, no backdoors.** Neither contract has a proxy, *delegatecall* or *selfdestruct*. Once art is written for a token, it can never be overwritten.
- **The portal can only do one thing:** burn Zombie #N from its holder, then mint #1,000,000 + N to that same holder.
- **Tested hard.** I ran it against the real Zombies contract on a copy of Base, fuzzed it with random callers, payments and glitch mixes, ran the Slither static analyzer, and rendered every one of the 1,117 Zombies with the heaviest possible glitch mixes, 3,222 renders in all, with no failures.
- **Verified.** Both contracts are verified on Basescan and Sourcify, so anyone can read the code.

To be clear, this was an internal review, not a paid third-party audit. The code is public for anyone who wants to check it.

## For holders

- **Easy in.** Connect at [edonchain.art/tools/zombie-portal](https://edonchain.art/tools/zombie-portal/), pick a Zombie and go. Smart-account wallets like MetaMask's approve and go through in **one confirmation.**
- **Bring the whole horde.** Batch mode sends up to 10 Zombies per transaction, free when they go through clean.
- **Open until December 31, 2026.** After that the portal closes by itself, but any holder of a Zombie #1–#1117 can reopen it for everyone for 24 hours for 0.0006 ETH. The portal is automated.
- **One way only.** Burning can't be undone. Any listing of the old token ends, and marketplaces show the new token as a new item.

## Quick answers

- *Does my Zombie change?*

No. Same art, same name, same traits (cleaned up). A glitch only adds traits.

- *Why a new token number?*

The old token has to be burned so each Zombie exists only once. Its new number is #1,000,000 plus the old one, so it's easy to find.

- *Why does OpenSea say "Airdrop"?*

The portal mints your new Zombie to itself and hands it to you in the same transaction (safer for every kind of wallet), and OpenSea labels that kind of mint an airdrop. It's your Zombie, minted in the portal.

- *What about #1118 and up?*

They're already fully onchain. No need to go through.

## Your Zombie is next.

[The Zombie Portal](https://edonchain.art/tools/zombie-portal/)

[https://edonchain.art/tools/zombie-portal/](https://edonchain.art/tools/zombie-portal/)

One way in. Forever on the other side. 🧟‍♂️⚡

## Contracts (Base):

- **Portal:** [https://basescan.org/address/0x9a2774d4625016458002952a45a9535cc7cb3ebb#code](https://basescan.org/address/0x9a2774d4625016458002952a45a9535cc7cb3ebb#code)
- **Renderer:** [https://basescan.org/address/0x4bb9d87664dda121d1094dfe400bb6f9284f70b8#code](https://basescan.org/address/0x4bb9d87664dda121d1094dfe400bb6f9284f70b8#code)
- **Zombies On Base:** [https://basescan.org/address/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b](https://basescan.org/address/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b)
