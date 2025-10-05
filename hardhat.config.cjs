require("@nomicfoundation/hardhat-ethers");

module.exports = {
  solidity: "0.8.19",
  networks: {
    polygonAmoy: {
      type: "http",
      url: "https://rpc-amoy.polygon.technology",
      accounts: ["0x***REMOVED***"],
      chainId: 80002
    }
  },
  etherscan: {
    apiKey: process.env.POLYGONSCAN_API_KEY || ""
  }
};
