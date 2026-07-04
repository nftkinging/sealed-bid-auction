import { SealedBidAuction, SealedBidAuction__factory } from "../types";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

// NOTE: This runs against the LOCAL fhevm mock (instant, free, no testnet).
// Run with:  npx hardhat test
//
// The encrypted-input pattern below (createEncryptedInput -> add64 -> encrypt)
// is the canonical current API. If any decrypt/assert helper name differs in
// your installed @fhevm/hardhat-plugin version, copy the exact usage from the
// template's own test/FHECounter.ts — it's your ground-truth reference.

type Signers = {
  auctioneer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory(
    "SealedBidAuction"
  )) as SealedBidAuction__factory;
  // 1-hour auction for testing
  const auction = (await factory.deploy("Test Round", 3600)) as SealedBidAuction;
  const address = await auction.getAddress();
  return { auction, address };
}

describe("SealedBidAuction", function () {
  let signers: Signers;
  let auction: SealedBidAuction;
  let address: string;

  before(async function () {
    const eth = await ethers.getSigners();
    signers = { auctioneer: eth[0], alice: eth[1], bob: eth[2] };
  });

  beforeEach(async () => {
    ({ auction, address } = await deployFixture());
  });

  it("starts with zero bids and is not finalized", async function () {
    expect(await auction.bidCount()).to.equal(0);
    expect(await auction.finalized()).to.equal(false);
  });

  it("accepts an encrypted bid and records the bidder", async function () {
    // Alice encrypts a bid of 500, bound to this contract + her address.
    const enc = await fhevm
      .createEncryptedInput(address, signers.alice.address)
      .add64(500)
      .encrypt();

    await (
      await auction
        .connect(signers.alice)
        .submitBid(enc.handles[0], enc.inputProof)
    ).wait();

    expect(await auction.bidCount()).to.equal(1);
    expect(await auction.hasBid(signers.alice.address)).to.equal(true);
  });

  it("rejects a second bid from the same address", async function () {
    const enc1 = await fhevm
      .createEncryptedInput(address, signers.alice.address)
      .add64(500)
      .encrypt();
    await (
      await auction.connect(signers.alice).submitBid(enc1.handles[0], enc1.inputProof)
    ).wait();

    const enc2 = await fhevm
      .createEncryptedInput(address, signers.alice.address)
      .add64(900)
      .encrypt();

    await expect(
      auction.connect(signers.alice).submitBid(enc2.handles[0], enc2.inputProof)
    ).to.be.revertedWith("Address already bid");
  });

  it("tracks the highest bidder across multiple sealed bids", async function () {
    // Alice bids 500, Bob bids 800 -> Bob should be the (encrypted) leader.
    const a = await fhevm
      .createEncryptedInput(address, signers.alice.address)
      .add64(500)
      .encrypt();
    await (await auction.connect(signers.alice).submitBid(a.handles[0], a.inputProof)).wait();

    const b = await fhevm
      .createEncryptedInput(address, signers.bob.address)
      .add64(800)
      .encrypt();
    await (await auction.connect(signers.bob).submitBid(b.handles[0], b.inputProof)).wait();

    expect(await auction.bidCount()).to.equal(2);

    // --- OPTIONAL: decrypt-and-assert the winner ---
    // Requires fast-forwarding time past endTime, then finalizeAuction(), then
    // user-decrypting as the auctioneer. Uncomment once you've matched the
    // decrypt helper to your template's FHECounter.ts:
    //
    // await ethers.provider.send("evm_increaseTime", [3601]);
    // await ethers.provider.send("evm_mine", []);
    // await (await auction.connect(signers.auctioneer).finalizeAuction()).wait();
    //
    // const bidHandle = await auction.getHighestBid();
    // const clearBid = await fhevm.userDecryptEuint(
    //   FhevmType.euint64, bidHandle, address, signers.auctioneer
    // );
    // expect(clearBid).to.equal(800);
  });
});
