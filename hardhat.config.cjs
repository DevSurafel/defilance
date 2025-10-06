require("@nomicfoundation/hardhat-ethers");

module.exports = {
    solidity: {
        version: "0.8.20",
        settings: {
            optimizer: {
                enabled: true,
                runs: 200
            },
            viaIR: true
        }
    },
    networks: {
        polygonAmoy: {
            url: "https://rpc-amoy.polygon.technology",
            accounts: ["0x***REMOVED***"],
            chainId: 80002
        }
    }
};
