---
title: The Undead Punks: Fully Onchain
date: 2026-12-07
summary: All 1,666 Undead Punks can now be claimed fully onchain on Base. Every trait redrawn by hand, a claim page inspired by the 2017 CryptoPunks wall, and two new verified contracts.
cover: cover.png
cover_alt: The Undead Punks, 1,666 punks, every trait redrawn, fully onchain on Base
tags: The Undead Punks, Launch
x: https://x.com/EdOnChain/status/2129911367536705996
---

The Undead Punks claim page is open on [edonchain.art](https://edonchain.art/tools/undead-punks/).

All 1,666 Undead Punks sit on one white wall. When a punk goes fully onchain, its tile turns blue. Anyone can watch the wall fill up, one punk at a time.

This is how I built it, and the idea behind it.

## The idea

In 2017, CryptoPunks went live with a simple page: a wall of every punk, and you could see which ones had been claimed. That page is a big part of NFT history, and I wanted The Undead Punks to have their own version of it, built with today's tools.

So the claim page works like this:

- **A white wall of all 1,666 punks.** White means waiting. Blue means claimed fully onchain.
- **Search** by number (420) or by trait (Zombie, Female, Hoodie).
- **Click any punk** to see its owner, its traits, and its page on OpenSea.
- **Connect your wallet** and only your punks show up, ready to transition.

![The wall](the-wall.mp4 "Every claimed punk turns blue")

## Why go onchain?

Until now, every Undead Punk was a 1,200 px image stored on Irys, and the token only held a link to it. Something outside the chain had to answer that link.

A fully onchain punk doesn't need a link. Its pixels are stored inside a contract on Base, and the image is drawn by a contract every time anyone asks for it. No file to lose, no server to keep paying for.

## I redrew every trait

Going onchain was the perfect moment to fix the art.

The original Undead Punks were generated in 2025, then hand-edited. They had a problem that always bugged me: every punk used the same male head, even the ones with long hair or lipstick. There was no Female at all.

So I went back to the pixel grid and redrew every trait by hand, at 24 x 24, in Aseprite:

- **New bases** in the four classic punk skin tones (Albino, Light, Medium, Dark), plus Zombie, Ape, Alien, Bones, Dot Bones, Carnivorbone, Good Meat, Mummy and Vampire.
- **A male and a female version** of every base and every trait that needed one. That gives the collection a new trait: **Gender. 917 male, 749 female.**
- **Animation redrawn.** 739 punks move, in 6 frames. The smoke from every cigarette, cigar, joint and pipe now rises as one flowing column instead of flickering.
- **The specials.** X-ray punks are built from the new traits in pure black and white. The 14 Night punks are built from the new traits in four Night colors.
- **The 1 of 1s, redrawn:** Spiderman, Pepe, Wojak, Deadpool, Batman, Captain America, Bane and Joker.

In the end: **224 hand-drawn layers, 11 groups, 174 colors**, across 25 versions of the trait file. Every one of the 1,666 punks is now built from these layers. None of them is a copy of the old image.

![Before and after](before-after.mp4 "Before (2025) and now (fully onchain)")

![224 hand-drawn layers](every-layer.mp4 "Every layer in the collection")

Each punk is drawn bottom to top, in the same order every time: Bases, Face, Neck, Ears, Beard, Head, Mouth, Mask, Eyes, Smoking, Nose.

![Built from traits](built-from-traits.mp4 "Each punk is drawn layer by layer, bottom to top")

Every punk also gets the same blue background, so the whole collection reads as one set.

![The 1 of 1s, redrawn](one-of-ones.mp4 "The 1 of 1s, redrawn")

## How the claim works

Undead Punk #N is burned, and it comes back in the **same collection** as token **#1,000,000 + N**, fully onchain. Undead Punk #566 becomes **#1,000,566**.

In one transaction:

1. **Your punk is burned.**
2. **Its art and traits are checked** against a fingerprint locked in the contract.
3. **The art is written onchain** on Base.
4. **The new punk is minted to you,** with a new trait: **Cause Of Death.**

![One transaction](the-claim.mp4 "Burn, check, store, mint")

**Cause Of Death** is picked at random when you claim, from a pool of 20: Bitten, Rugged, Gas Fees, Paper Hands, Aped In, Liquidated, FOMO, No Sleep, Bad Mint, Bad TX, Front-Run, Went To Zero, FUD, Lost Seed, Bought Top, Sold Bottom, Overtraded, Airdropped, NGMI and Left On Read.

It's free. You only pay Base gas. One approval, then up to 12 punks per transaction.

## The smart contracts

There are two contracts, both new, both verified on Basescan and Sourcify.

**The portal (UndeadPortal)**

- Before launch, the exact art and traits of all 1,666 punks were hashed into one fingerprint, a Merkle root, stored in the portal.
- When you claim, your punk's art travels with your transaction and the portal checks it against that fingerprint. If a single byte is different, the whole transaction fails. The art that goes onchain is the art I drew. Nobody can slip in anything else.
- The portal can only do one thing: burn Undead Punk #N from its holder and mint #1,000,000 + N to that same holder. Only the holder can send their own punk through.
- `claimedMap()` returns the claimed state of all 1,666 punks in a single call. That's what paints the wall.

**The renderer (UndeadRenderer)**

- Each punk's art is stored as compact pixel runs with SSTORE2: the bytes are written as the code of a tiny contract that can never run. It's write-once. Once a punk is stored, it can never be changed.
- Every time someone looks at a punk, the renderer builds its SVG live from those runs: crisp pixels, and the 6 animation frames played back as a loop.
- It also returns the metadata: name, Type, Gender, every trait, Count and Cause Of Death, all from onchain data.
- Anyone can load a punk straight from the chain over web3://, for example through w3link.

**Built to be trusted**

- **No upgrades, no backdoors.** No proxy, no *delegatecall*, no *selfdestruct*.
- **Tested hard.** I rendered all 1,666 punks through the contract and compared them to the frozen art: 1,666 out of 1,666 match, byte for byte. I also ran the full claim against the real Undead Punks contract on a copy of Base.
- **Verified.** Anyone can read the code.

To be clear, this was an internal review, not a paid third-party audit. The code is public for anyone who wants to check it.

## Quick answers

- *Does my punk keep its number?*

Yes, plus 1,000,000. #566 becomes #1,000,566, in the same collection.

- *Is Cause Of Death random?*

Yes. It's picked when you claim and it's cosmetic, just for fun.

- *Can I undo it?*

No. The old token is burned. Any listing of it ends, and marketplaces show the new token as a new item.

- *Do I have to transition all of them?*

No. One at a time or all at once, your call.

## Your punk is next.

[The Undead Punks](https://edonchain.art/tools/undead-punks/)

[https://edonchain.art/tools/undead-punks/](https://edonchain.art/tools/undead-punks/)

Every new claim is posted live by @ZombiesOnBase. 🧟‍♂️

## Contracts (Base):

- **Portal:** [https://basescan.org/address/0x3c090279ad2c1000c882f957ebae7d171dce4816#code](https://basescan.org/address/0x3c090279ad2c1000c882f957ebae7d171dce4816#code)
- **Renderer:** [https://basescan.org/address/0xc9d324f6b44007aadaa719d37631379a82efb026#code](https://basescan.org/address/0xc9d324f6b44007aadaa719d37631379a82efb026#code)
- **The Undead Punks:** [https://basescan.org/address/0xe96e9204fcbd5858a0a322efc662f83e681a74ff](https://basescan.org/address/0xe96e9204fcbd5858a0a322efc662f83e681a74ff)
