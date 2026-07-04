// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64, ebool, eaddress} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title SealedBidAuction
/// @notice A confidential sealed-bid auction built on Zama's FHEVM.
///         Every bid is encrypted end-to-end. While the auction is open, NOBODY
///         (not even the auctioneer) can see any bid or who is currently winning.
///         The contract tracks the highest bid and highest bidder entirely on
///         encrypted data. When the auction closes, only the auctioneer is granted
///         permission to decrypt the winner and the winning amount off-chain via
///         the SDK's EIP-712 user-decryption flow. Losing bids are never revealed
///         to anyone, ever.
///
/// @dev    Two lines to sanity-check against your freshly-installed @fhevm/solidity
///         version on first compile (both are flagged inline with VERIFY):
///           1. The config base contract name (ZamaEthereumConfig).
///           2. FHE.asEaddress(...) and FHE.select(...) on the eaddress type.
///         If either name differs in your installed version, your editor's
///         autocomplete on the `FHE.` library will show the correct one instantly.
contract SealedBidAuction is ZamaEthereumConfig {
    // ----- Public, non-secret metadata (fine to be on-chain in the clear) -----
    address public immutable auctioneer;
    string public title;
    uint256 public endTime;
    bool public finalized;
    uint256 public bidCount;

    // ----- Encrypted state (the whole point) -----
    euint64 private _highestBid;       // encrypted highest bid amount
    eaddress private _highestBidder;   // encrypted address of the current leader

    // ----- One-bid-per-address bookkeeping (public is fine: it leaks WHO bid,
    //       not WHAT they bid; for a procurement demo that is acceptable) -----
    mapping(address => bool) public hasBid;

    event BidSubmitted(address indexed bidder);
    event AuctionFinalized();

    /// @param _title          Human-readable label for the auction round.
    /// @param _durationSeconds How long bidding stays open, in seconds.
    constructor(string memory _title, uint256 _durationSeconds) {
        auctioneer = msg.sender;
        title = _title;
        endTime = block.timestamp + _durationSeconds;

        // Initialise encrypted leaders to zero / the zero address.
        _highestBid = FHE.asEuint64(0);
        _highestBidder = FHE.asEaddress(address(0)); // VERIFY: FHE.asEaddress

        // ACL is MANDATORY. Without allowThis, the contract cannot reuse these
        // ciphertexts in later transactions and reads will silently fail.
        FHE.allowThis(_highestBid);
        FHE.allowThis(_highestBidder);
    }

    /// @notice Submit a sealed (encrypted) bid. One bid per address.
    /// @param encryptedBid An externalEuint64 handle produced client-side by the SDK.
    /// @param inputProof   The matching ZK proof produced client-side by the SDK.
    function submitBid(externalEuint64 encryptedBid, bytes calldata inputProof) external {
        require(block.timestamp < endTime, "Auction has ended");
        require(!hasBid[msg.sender], "Address already bid");
        hasBid[msg.sender] = true;
        bidCount++;

        // Validate + unwrap the external ciphertext into a usable euint64.
        // fromExternal binds the ciphertext to THIS contract and THIS msg.sender,
        // so a bid encrypted for someone else cannot be replayed here.
        euint64 bid = FHE.fromExternal(encryptedBid, inputProof);

        // Encrypted comparison: is this new bid strictly greater than the leader?
        ebool isHigher = FHE.gt(bid, _highestBid);

        // Encrypted conditional update. No branch is revealed on-chain — both the
        // amount and the leader address are chosen obliviously.
        _highestBid = FHE.select(isHigher, bid, _highestBid);
        _highestBidder = FHE.select(isHigher, FHE.asEaddress(msg.sender), _highestBidder); // VERIFY: select on eaddress

        // Re-authorise the contract to keep operating on the updated ciphertexts.
        FHE.allowThis(_highestBid);
        FHE.allowThis(_highestBidder);

        emit BidSubmitted(msg.sender);
    }

    /// @notice Close the auction and unlock the result for the auctioneer only.
    ///         Can only be called after endTime, once, by the auctioneer.
    function finalizeAuction() external {
        require(block.timestamp >= endTime, "Auction still open");
        require(!finalized, "Already finalized");
        require(msg.sender == auctioneer, "Only auctioneer");
        finalized = true;

        // Grant the auctioneer permission to decrypt these two ciphertexts
        // off-chain through the SDK (EIP-712 user decryption). This is the
        // "reveal" — and it is the ONLY decryption that ever happens.
        FHE.allow(_highestBid, auctioneer);
        FHE.allow(_highestBidder, auctioneer);

        emit AuctionFinalized();
    }

    // ----- Views returning the encrypted handles for the frontend to decrypt -----
    // (Decryption only succeeds for an address the contract has FHE.allow'd, i.e.
    //  the auctioneer after finalize. Anyone else gets nothing usable.)
    function getHighestBid() external view returns (euint64) {
        return _highestBid;
    }

    function getHighestBidder() external view returns (eaddress) {
        return _highestBidder;
    }
}
