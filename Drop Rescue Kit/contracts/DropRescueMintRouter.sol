// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * DropRescueMintRouter
 *
 * Purpose:
 * - Restore a public mint path to an existing ERC-721 collection contract.
 * - Keep behavior transparent and easy to verify on Etherscan.
 *
 * Notes:
 * - Deploy one router per rescued collection.
 * - This contract does not create a new collection.
 */
contract DropRescueMintRouter {
    error NotOwner();
    error InvalidAddress();
    error InvalidSelector();
    error InvalidQuantity();
    error InvalidValue();
    error MintingPaused();
    error QuantityTooHigh();
    error RouterSoldOut();
    error ReentrancyLocked();
    error QuantityExceedsUint16();
    error MintForwardFailed(bytes data);
    error WithdrawFailed();

    enum MintStyle {
        FOUNDATION_COUNT_TO, // fn(uint16 count, address to)
        ADDRESS_ONLY, // fn(address to)
        ADDRESS_QUANTITY, // fn(address to, uint256 quantity)
        QUANTITY_ADDRESS // fn(uint256 quantity, address to)
    }

    address public owner;
    address public collection;
    address public payoutAddress;

    uint256 public mintPriceWei;
    uint256 public maxMintableThroughRouter; // 0 = uncapped
    uint256 public maxPerMint; // 0 = uncapped
    uint256 public mintedThroughRouter;
    bool public paused;

    MintStyle public mintStyle;
    bytes4 public mintSelector;

    uint256 private _lock;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event CollectionUpdated(address indexed previousCollection, address indexed newCollection);
    event PayoutAddressUpdated(address indexed previousPayout, address indexed newPayout);
    event MintPriceUpdated(uint256 previousPriceWei, uint256 newPriceWei);
    event RouterSupplyCapUpdated(uint256 previousCap, uint256 newCap);
    event MaxPerMintUpdated(uint256 previousMaxPerMint, uint256 newMaxPerMint);
    event PauseStatusUpdated(bool isPaused);
    event MintRouteUpdated(MintStyle previousStyle, MintStyle newStyle, bytes4 previousSelector, bytes4 newSelector);
    event MintExecuted(address indexed minter, uint256 quantity, uint256 amountPaidWei, uint256 firstTokenIdHint);
    event FundsWithdrawn(address indexed to, uint256 amountWei);

    constructor(
        address owner_,
        address collection_,
        address payoutAddress_,
        uint256 mintPriceWei_,
        uint256 maxMintableThroughRouter_,
        uint256 maxPerMint_,
        MintStyle mintStyle_,
        bytes4 mintSelector_
    ) {
        if (owner_ == address(0) || collection_ == address(0) || payoutAddress_ == address(0)) {
            revert InvalidAddress();
        }
        if (mintSelector_ == bytes4(0)) revert InvalidSelector();

        owner = owner_;
        collection = collection_;
        payoutAddress = payoutAddress_;
        mintPriceWei = mintPriceWei_;
        maxMintableThroughRouter = maxMintableThroughRouter_;
        maxPerMint = maxPerMint_;
        mintStyle = mintStyle_;
        mintSelector = mintSelector_;
        paused = false;

        emit OwnershipTransferred(address(0), owner_);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert MintingPaused();
        _;
    }

    modifier nonReentrant() {
        if (_lock == 1) revert ReentrancyLocked();
        _lock = 1;
        _;
        _lock = 0;
    }

    function mint(uint256 quantity) external payable whenNotPaused nonReentrant {
        if (quantity == 0) revert InvalidQuantity();

        if (maxPerMint != 0 && quantity > maxPerMint) revert QuantityTooHigh();

        uint256 nextMinted = mintedThroughRouter + quantity;
        if (maxMintableThroughRouter != 0 && nextMinted > maxMintableThroughRouter) {
            revert RouterSoldOut();
        }

        uint256 expectedValue = mintPriceWei * quantity;
        if (msg.value != expectedValue) revert InvalidValue();

        uint256 firstTokenIdHint = _forwardMint(msg.sender, quantity);
        mintedThroughRouter = nextMinted;

        emit MintExecuted(msg.sender, quantity, msg.value, firstTokenIdHint);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert InvalidAddress();
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function setPause(bool isPaused) external onlyOwner {
        paused = isPaused;
        emit PauseStatusUpdated(isPaused);
    }

    function setCollection(address newCollection) external onlyOwner {
        if (newCollection == address(0)) revert InvalidAddress();
        address previous = collection;
        collection = newCollection;
        emit CollectionUpdated(previous, newCollection);
    }

    function setPayoutAddress(address newPayoutAddress) external onlyOwner {
        if (newPayoutAddress == address(0)) revert InvalidAddress();
        address previous = payoutAddress;
        payoutAddress = newPayoutAddress;
        emit PayoutAddressUpdated(previous, newPayoutAddress);
    }

    function setMintPriceWei(uint256 newMintPriceWei) external onlyOwner {
        uint256 previous = mintPriceWei;
        mintPriceWei = newMintPriceWei;
        emit MintPriceUpdated(previous, newMintPriceWei);
    }

    function setRouterSupplyCap(uint256 newCap) external onlyOwner {
        if (newCap != 0 && newCap < mintedThroughRouter) revert InvalidQuantity();
        uint256 previous = maxMintableThroughRouter;
        maxMintableThroughRouter = newCap;
        emit RouterSupplyCapUpdated(previous, newCap);
    }

    function setMaxPerMint(uint256 newMaxPerMint) external onlyOwner {
        uint256 previous = maxPerMint;
        maxPerMint = newMaxPerMint;
        emit MaxPerMintUpdated(previous, newMaxPerMint);
    }

    function setMintRoute(MintStyle newStyle, bytes4 newSelector) external onlyOwner {
        if (newSelector == bytes4(0)) revert InvalidSelector();
        MintStyle previousStyle = mintStyle;
        bytes4 previousSelector = mintSelector;
        mintStyle = newStyle;
        mintSelector = newSelector;
        emit MintRouteUpdated(previousStyle, newStyle, previousSelector, newSelector);
    }

    function withdraw() external onlyOwner nonReentrant {
        uint256 balance = address(this).balance;
        if (balance == 0) return;
        (bool ok, ) = payable(payoutAddress).call{value: balance}("");
        if (!ok) revert WithdrawFailed();
        emit FundsWithdrawn(payoutAddress, balance);
    }

    function remainingRouterMintable() external view returns (uint256) {
        if (maxMintableThroughRouter == 0) return type(uint256).max;
        if (mintedThroughRouter >= maxMintableThroughRouter) return 0;
        return maxMintableThroughRouter - mintedThroughRouter;
    }

    function _forwardMint(address to, uint256 quantity) internal returns (uint256 firstTokenIdHint) {
        if (mintStyle == MintStyle.FOUNDATION_COUNT_TO) {
            if (quantity > type(uint16).max) revert QuantityExceedsUint16();
            bytes memory callData = abi.encodeWithSelector(mintSelector, uint16(quantity), to);
            return _forwardCallAndDecodeUint(callData);
        }

        if (mintStyle == MintStyle.ADDRESS_ONLY) {
            uint256 lastReturnedTokenId;
            for (uint256 i = 0; i < quantity; i++) {
                bytes memory callDataSingle = abi.encodeWithSelector(mintSelector, to);
                lastReturnedTokenId = _forwardCallAndDecodeUint(callDataSingle);
                if (i == 0) firstTokenIdHint = lastReturnedTokenId;
            }
            return firstTokenIdHint;
        }

        if (mintStyle == MintStyle.ADDRESS_QUANTITY) {
            bytes memory callDataAddrQty = abi.encodeWithSelector(mintSelector, to, quantity);
            return _forwardCallAndDecodeUint(callDataAddrQty);
        }

        bytes memory callDataQtyAddr = abi.encodeWithSelector(mintSelector, quantity, to);
        return _forwardCallAndDecodeUint(callDataQtyAddr);
    }

    function _forwardCallAndDecodeUint(bytes memory callData) internal returns (uint256 value) {
        (bool ok, bytes memory retData) = collection.call(callData);
        if (!ok) revert MintForwardFailed(retData);

        if (retData.length >= 32) {
            value = abi.decode(retData, (uint256));
        } else {
            value = 0;
        }
    }
}
