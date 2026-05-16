// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IFoundationMintCollectionV2 {
  function mintCountTo(uint16 count, address to) external returns (uint256 firstTokenId);
}

contract FoundationPublicMintRouterV2 {
  error NotOwner();
  error MintPaused();
  error InvalidAddress();
  error InvalidCollection();
  error InvalidMintPrice();
  error InvalidMintLimit();
  error CollectionNotConfigured();
  error CollectionMintDisabled();
  error IncorrectPayment(uint256 expected, uint256 received);
  error WalletMintLimitReached();
  error InvalidFallbackData();
  error WithdrawFailed();

  struct CollectionConfig {
    bool configured;
    bool enabled;
    uint96 mintPriceWei;
    uint32 maxPerWallet;
  }

  event Minted(
    address indexed collection,
    address indexed minter,
    address indexed recipient,
    uint256 firstTokenId,
    uint256 priceWei
  );
  event CollectionConfigUpdated(
    address indexed collection,
    uint256 mintPriceWei,
    uint256 maxPerWallet,
    bool enabled
  );
  event MintPausedUpdated(bool paused);
  event OwnerUpdated(address indexed owner);
  event PayoutAddressUpdated(address indexed payoutAddress);
  event FundsWithdrawn(address indexed to, uint256 amountWei);

  address public owner;
  address public payoutAddress;
  uint256 public totalMints;
  bool public mintPaused;

  mapping(address => CollectionConfig) private collectionConfigs;
  mapping(address => uint256) public totalMintsByCollection;
  mapping(address => mapping(address => uint256)) public mintedByWalletByCollection;

  modifier onlyOwner() {
    if (msg.sender != owner) revert NotOwner();
    _;
  }

  constructor(address initialOwner, address initialPayoutAddress) {
    if (initialOwner == address(0) || initialPayoutAddress == address(0)) {
      revert InvalidAddress();
    }

    owner = initialOwner;
    payoutAddress = initialPayoutAddress;
  }

  receive() external payable {
    revert InvalidFallbackData();
  }

  fallback() external payable {
    address collectionAddress = _decodeFallbackCollection(msg.data);
    _mintTo(collectionAddress, msg.sender);
  }

  function mint(address collectionAddress) external payable returns (uint256 firstTokenId) {
    return _mintTo(collectionAddress, msg.sender);
  }

  function mintTo(address collectionAddress, address recipient) external payable returns (uint256 firstTokenId) {
    if (recipient == address(0)) revert InvalidAddress();
    return _mintTo(collectionAddress, recipient);
  }

  function setCollectionConfig(
    address collectionAddress,
    uint256 mintPriceWei,
    uint256 maxPerWallet,
    bool enabled
  ) external onlyOwner {
    if (collectionAddress == address(0)) revert InvalidCollection();
    if (mintPriceWei == 0) revert InvalidMintPrice();
    if (maxPerWallet > type(uint32).max) revert InvalidMintLimit();

    collectionConfigs[collectionAddress] = CollectionConfig({
      configured: true,
      enabled: enabled,
      mintPriceWei: uint96(mintPriceWei),
      maxPerWallet: uint32(maxPerWallet)
    });

    emit CollectionConfigUpdated(collectionAddress, mintPriceWei, maxPerWallet, enabled);
  }

  function setCollectionEnabled(address collectionAddress, bool enabled) external onlyOwner {
    CollectionConfig memory config = collectionConfigs[collectionAddress];
    if (!config.configured) revert CollectionNotConfigured();

    config.enabled = enabled;
    collectionConfigs[collectionAddress] = config;
    emit CollectionConfigUpdated(collectionAddress, config.mintPriceWei, config.maxPerWallet, enabled);
  }

  function getCollectionConfig(address collectionAddress)
    external
    view
    returns (
      bool configured,
      bool enabled,
      uint256 mintPriceWei,
      uint256 maxPerWallet,
      uint256 mintsForCollection
    )
  {
    CollectionConfig memory config = collectionConfigs[collectionAddress];
    return (
      config.configured,
      config.enabled,
      config.mintPriceWei,
      config.maxPerWallet,
      totalMintsByCollection[collectionAddress]
    );
  }

  function setMintPaused(bool paused) external onlyOwner {
    mintPaused = paused;
    emit MintPausedUpdated(paused);
  }

  function setOwner(address newOwner) external onlyOwner {
    if (newOwner == address(0)) revert InvalidAddress();
    owner = newOwner;
    emit OwnerUpdated(newOwner);
  }

  function setPayoutAddress(address newPayoutAddress) external onlyOwner {
    if (newPayoutAddress == address(0)) revert InvalidAddress();
    payoutAddress = newPayoutAddress;
    emit PayoutAddressUpdated(newPayoutAddress);
  }

  function withdraw() external onlyOwner {
    _withdrawAll();
  }

  function _mintTo(address collectionAddress, address recipient) internal returns (uint256 firstTokenId) {
    if (collectionAddress == address(0)) revert InvalidCollection();
    if (recipient == address(0)) revert InvalidAddress();
    if (mintPaused) revert MintPaused();

    CollectionConfig memory config = collectionConfigs[collectionAddress];
    if (!config.configured) revert CollectionNotConfigured();
    if (!config.enabled) revert CollectionMintDisabled();
    if (msg.value != uint256(config.mintPriceWei)) {
      revert IncorrectPayment(config.mintPriceWei, msg.value);
    }

    uint256 walletMintCount = mintedByWalletByCollection[collectionAddress][msg.sender];
    uint256 walletLimit = config.maxPerWallet;
    if (walletLimit > 0 && walletMintCount + 1 > walletLimit) {
      revert WalletMintLimitReached();
    }

    unchecked {
      mintedByWalletByCollection[collectionAddress][msg.sender] = walletMintCount + 1;
      totalMintsByCollection[collectionAddress] += 1;
      totalMints += 1;
    }

    firstTokenId = IFoundationMintCollectionV2(collectionAddress).mintCountTo(1, recipient);
    emit Minted(collectionAddress, msg.sender, recipient, firstTokenId, msg.value);

    _withdrawAll();
  }

  function _decodeFallbackCollection(bytes calldata rawData) internal pure returns (address collectionAddress) {
    if (rawData.length == 20) {
      assembly {
        collectionAddress := shr(96, calldataload(rawData.offset))
      }
      return collectionAddress;
    }

    if (rawData.length == 32) {
      assembly {
        collectionAddress := and(calldataload(rawData.offset), 0xffffffffffffffffffffffffffffffffffffffff)
      }
      return collectionAddress;
    }

    revert InvalidFallbackData();
  }

  function _withdrawAll() internal {
    uint256 balance = address(this).balance;
    if (balance == 0) return;

    (bool ok, ) = payable(payoutAddress).call{ value: balance }("");
    if (!ok) revert WithdrawFailed();
    emit FundsWithdrawn(payoutAddress, balance);
  }
}
