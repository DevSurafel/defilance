require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");

// Only attach a deployer account when a key is configured, so that
// `npx hardhat compile` and `npx hardhat test` work without any secrets.
const deployerKey = process.env.DEPLOYER_PRIVATE_KEY;
const accounts = deployerKey ? [deployerKey] : [];

module.exports = {
    solidity: {
        version: "0.8.20",
        settings: {
            optimizer: {
                enabled: true,
                runs: 1
            },
            viaIR: true
        }
    },
    networks: {
        polygonAmoy: {
            url: process.env.AMOY_RPC_URL || "https://rpc-amoy.polygon.technology",
            accounts,
            chainId: 80002
        }
    }
};
