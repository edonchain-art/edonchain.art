---
title: The Hell Portal: bringing Zombies In Hell home, fully onchain
date: 2026-11-29
summary: The 215 Zombies In Hell, airdropped to the holders who burned Zombies in the live auctions, can now come home to Zombies On Base, fully onchain and animated in their fire. Free, just gas.
cover: cover.png
cover_alt: Hell Portal is open
tags: Zombies On Base, Hell Portal, Launch
x: https://x.com/EdOnChain/status/2127086204948525422
---

Today the Hell Portal opens on [edonchain.art](https://edonchain.art).

It's the second portal for Zombies On Base, after the Zombie Portal. This one is for a very specific group of Zombies: the ones that went to hell.

## Where Zombies In Hell come from

![215 Zombies On Base were burned and 215 Zombies In Hell were created.](the-215-burned.mp4 "215 Zombies On Base were burned and 215 Zombies In Hell were created.")

Zombies On Base started as 999 Zombies. During the live auctions, holders burned their Zombies to create the **Zombie Artifacts, Zombie Heroes and Zombie Villains**. In all, **215 Zombies On Base were burned**, and their numbers disappeared from the collection.

To thank the holders who played, I airdropped them **Zombies In Hell**: a separate collection of 215 Zombies burning in animated fire, one placeholder for every burned number.

Until now, Zombies In Hell lived in their own collection, with their images hosted off-chain. The Hell Portal brings them home.

## How the Hell Portal works

![Burn a Zombie In Hell and mint it fully onchain in the main Zombies On Base contract.](how-the-hell-portal-works.mp4 "Burn a Zombie In Hell and mint it fully onchain in the main Zombies On Base contract.")

You send your Zombie In Hell through. In one transaction:

1. **Your Zombie In Hell burns.** The portal checks that you hold it, then burns it. Only you can send your own.
2. **It comes home to Zombies On Base.** The same Zombie is minted into Zombies On Base and sent to your wallet.
3. **It takes the number of a burned Zombie.** Each Zombie In Hell is matched with one of the 215 burned numbers. Its name is **Zombie In Hell #<that number>**, and its token is #2,000,000 plus that number. Zombies In Hell #18 becomes **Zombie In Hell #99**, token #2,000,099.

Same art, same traits, plus two new ones: **Background: In Hell** and **Animated: Yes**. Its description says which Zombie it replaces, for example: *"Zombie #99 was burned. This Zombie In Hell takes its number, fully onchain, through the Hell Portal."*

**It's free.** No fee, just the Base network fee, a fraction of a cent.

## Fully onchain, fire included

Every Zombie In Hell was converted back into its exact pixels: the Zombie on a 65×65 grid, with all five frames of its fire.

- The **fire** is the same for every Zombie, so it's stored on Base **once** and shared by all 215.
- Each **Zombie** is stored as its own small layer on top: about 4 KB on average.
- A contract on Base, the **Hell renderer**, draws the animated image every time someone looks at it: fire first, then the Zombie, frame by frame.

No image links that can break. As long as Base exists, so does your Zombie In Hell, burning forever.

Before launch, the art and traits of all 215 were hashed into a fingerprint (a Merkle root) stored in the portal. When you go through, your Zombie's art travels with the transaction and the contract checks it against that fingerprint. If one byte is off, it's rejected. The art that ends up onchain is provably the original.

**For holders**

- **Go to [edonchain.art/tools/hell-portal](https://edonchain.art/tools/hell-portal/)**
- **Check any wallet** before connecting: type an address, ENS name or Basename to see its Zombies In Hell.
- **Connect** the wallet holding Zombies In Hell.
- **Bring them all.** Select several (or all) and send them together: one approval, then one transaction for every 8 Zombies.
- **One confirmation** on smart-account wallets like MetaMask's: approve and send in a single step.
- **Check any wallet** before connecting: type an address, ENS name or Basename to see its Zombies In Hell.
- **One way only.** Burning can't be undone. Any listing of the old token ends, and marketplaces show your Zombie as a new item in Zombies On Base.

Once home, your Zombie In Hell also shows up in the Zombie Portal, where you can download its animated GIF and its Certificate of Death, or put it in a collage with the rest of your horde.

## Built to be trusted

- **No upgrades, no backdoors.** Neither contract can be upgraded, and art written for a token can never be overwritten.
- **The portal does one thing:** burn your Zombie In Hell, then mint its Zombies On Base token to you.
- **Tested** against the real contracts on a copy of Base: every one of the 215 images rendered byte-for-byte, single and batch sends.
- **Verified** on Basescan and Sourcify, so anyone can read the code.

## Already home

![Zombies In Hell now home, fully onchain.](coming-home-4x2.gif "Zombies In Hell now home, fully onchain.")

29 Zombies In Hell have already made the trip. 186 are still burning.

## Yours is next.

→ [**edonchain.art/tools/hell-portal**](https://edonchain.art/tools/hell-portal/)

Burn in hell. Come home onchain. 🔥🧟

## Contracts (Base):

- Hell Portal: [https://basescan.org/address/0xCBD3cfE423ec0EB12Db1150B58aC8438210bB4F2](https://basescan.org/address/0xCBD3cfE423ec0EB12Db1150B58aC8438210bB4F2)
- Hell renderer: [https://basescan.org/address/0xd5c26f42bdf95e009D2786D4c0E49Dbd76B1ddAC](https://basescan.org/address/0xd5c26f42bdf95e009D2786D4c0E49Dbd76B1ddAC)
- Zombies In Hell: [https://basescan.org/address/0x0a45abb246f0a413aa757c52ea34f2f5b9c4da1e](https://basescan.org/address/0x0a45abb246f0a413aa757c52ea34f2f5b9c4da1e)
- Zombies On Base: [https://basescan.org/address/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b](https://basescan.org/address/0xa2d33352e3e2b4fe1b8af7387c375828197bcd9b)

Thank you for reading,

EdOnChain
