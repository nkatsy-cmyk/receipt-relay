// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IToken {
    function balanceOf(address account) external view returns (uint256);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Aevum testnet invoice registry. Funds go straight to the merchant.
contract InvoiceBook {
    struct Invoice {
        uint96 amount;
        uint64 expiresAt;
        uint64 paidBlock;
        address designatedPayer;
        address paidBy;
    }

    IToken public immutable token;
    address public immutable merchant;
    mapping(bytes32 => Invoice) public invoices;

    error InvalidToken();
    error MerchantOnly();
    error InvalidInvoice();
    error InvoiceExists();
    error InvoiceMissing();
    error InvoiceExpired();
    error AlreadyPaid();
    error WrongPayer();
    error TransferFailed();

    event InvoiceIssued(bytes32 indexed invoiceId, uint96 amount, uint64 expiresAt, address indexed designatedPayer);
    event InvoicePaid(bytes32 indexed invoiceId, address indexed payer, address indexed merchant, uint96 amount);

    constructor(address token_) {
        if (token_.code.length == 0) revert InvalidToken();
        token = IToken(token_);
        merchant = msg.sender;
    }

    function issue(bytes32 invoiceId, uint96 amount, uint64 expiresAt, address designatedPayer) external {
        if (msg.sender != merchant) revert MerchantOnly();
        if (invoiceId == bytes32(0) || amount == 0 || expiresAt <= block.timestamp || designatedPayer == merchant) {
            revert InvalidInvoice();
        }
        if (invoices[invoiceId].amount != 0) revert InvoiceExists();
        invoices[invoiceId] = Invoice(amount, expiresAt, 0, designatedPayer, address(0));
        emit InvoiceIssued(invoiceId, amount, expiresAt, designatedPayer);
    }

    function pay(bytes32 invoiceId) external {
        Invoice storage invoice = invoices[invoiceId];
        if (invoice.amount == 0) revert InvoiceMissing();
        if (invoice.paidBlock != 0) revert AlreadyPaid();
        if (block.timestamp >= invoice.expiresAt) revert InvoiceExpired();
        if (msg.sender == merchant || (invoice.designatedPayer != address(0) && invoice.designatedPayer != msg.sender)) {
            revert WrongPayer();
        }
        invoice.paidBlock = uint64(block.number);
        invoice.paidBy = msg.sender;
        uint256 beforeBalance = token.balanceOf(merchant);
        if (!token.transferFrom(msg.sender, merchant, invoice.amount)) revert TransferFailed();
        if (token.balanceOf(merchant) != beforeBalance + invoice.amount) revert TransferFailed();
        emit InvoicePaid(invoiceId, msg.sender, merchant, invoice.amount);
    }
}
